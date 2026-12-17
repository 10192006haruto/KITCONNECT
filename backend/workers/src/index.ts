import { checkDiscordApi } from "./discord-api";

interface WorkerEnv extends Env {
  DISCORD_PUBLIC_KEY: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_IDEA_CHANNEL_ID?: string;
  GAS_TO_WORKER_SECRET?: string;
}

// 16進数文字列をバイト列に変換する
function hexToBytes(hex: string) {
  return Uint8Array.from(
    hex.match(/.{2}/g) ?? [],
    (byte) => parseInt(byte, 16),
  );
}

// Discordからのリクエストの署名を検証する
async function verifyDiscordSignature(
  publicKey: string,
  signature: string,
  timestamp: string,
  body: ArrayBuffer,
): Promise<boolean> {
  if (!/^[0-9a-fA-F]{128}$/.test(signature)) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(publicKey),
      { name: "Ed25519" },
      false,
      ["verify"],
    );

    const timestampBytes = new TextEncoder().encode(timestamp);

    const message = new Uint8Array(
      timestampBytes.length + body.byteLength,
    );

    message.set(timestampBytes);
    message.set(new Uint8Array(body), timestampBytes.length);

    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      hexToBytes(signature),
      message,
    );
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/internal/discord/idea-messages") {
      return checkDiscordApi(request, env, "messages");
    }

    if (url.pathname === "/internal/discord/health") {
      return checkDiscordApi(request, env);
    }

    // 既存の接続確認用エンドポイント
    if (request.method === "GET" && url.pathname === "/") {
      return new Response("Hello World!");
    }

    // Discord Interactions専用エンドポイント
    if (url.pathname !== "/interactions") {
      return new Response("Not Found", { status: 404 });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "POST" },
      });
    }

    const publicKey = env.DISCORD_PUBLIC_KEY;

    if (!publicKey || !/^[0-9a-fA-F]{64}$/.test(publicKey)) {
      console.error("Discord public key is not configured correctly.");

      return new Response("Internal Server Error", {
        status: 500,
      });
    }

    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");

    if (!signature || !timestamp) {
      return new Response("Unauthorized", { status: 401 });
    }

    // JSONに変換する前のリクエスト本文を使用する
    const body = await request.arrayBuffer();

    const verified = await verifyDiscordSignature(
      publicKey,
      signature,
      timestamp,
      body,
    );

    if (!verified) {
      return new Response("Invalid request signature", {
        status: 401,
      });
    }

    let interaction: unknown;

    try {
      interaction = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    // DiscordのPINGにPONGを返す
    if (
      typeof interaction === "object" &&
      interaction !== null &&
      "type" in interaction &&
      interaction.type === 1
    ) {
      console.log("Discord PING received.");

      return Response.json({ type: 1 });
    }

    return new Response("Unsupported interaction type", {
      status: 400,
    });
  },
} satisfies ExportedHandler<WorkerEnv>;
