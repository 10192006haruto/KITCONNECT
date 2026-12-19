import { checkDiscordApi } from "./discord-api";
import { handleDiscordRequest } from "./discord-proxy";
import { sendGasAction } from "./gas-api";
import { parseIdeaInteraction } from "./interaction";
import { buildInterestWelcomeMessage, updateInteractionResponse } from "./interaction-response";

interface WorkerEnv {
  DISCORD_PUBLIC_KEY: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_IDEA_CHANNEL_ID?: string;
  DISCORD_OFFICER_CHANNEL_ID?: string;
  DISCORD_PROJECT_CHANNEL_ID?: string;
  DISCORD_IDEA_STICKER_IDS?: string;
  DISCORD_PROJECT_STICKER_IDS?: string;
  DISCORD_PROJECT_STICKER_ID?: string;
  GAS_TO_WORKER_SECRET?: string;
  WORKER_GAS_SHARED_SECRET?: string;
  GAS_WEB_APP_URL?: string;
  INTERNAL_SHARED_SECRET?: string;
  DISCORD_GUILD_ID?: string;
  DISCORD_APPLICATION_ID?: string;
  INTERACTIONS_TEST_MODE?: string;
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
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/internal/discord") {
      return handleDiscordRequest(request, env);
    }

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

    const action = parseIdeaInteraction(interaction);

    if (action) {
      const testMode = env.INTERACTIONS_TEST_MODE === "true";
      const normalMode = env.INTERACTIONS_TEST_MODE === "false";
      if (!testMode && !normalMode) {
        return Response.json({
          type: 4,
          data: {
            content: "現在、この操作は利用できません。",
            flags: 64,
          },
        });
      }

      const timestampMs = Number(timestamp) * 1000;

      if (
        !/^\d{1,12}$/.test(timestamp) ||
        Math.abs(Date.now() - timestampMs) > 300000
      ) {
        return new Response("Expired request", {
          status: 401,
        });
      }

      if (
        !env.DISCORD_GUILD_ID ||
        action.guild_id !== env.DISCORD_GUILD_ID
      ) {
        return new Response("Forbidden", {
          status: 403,
        });
      }

      if (
        typeof interaction !== "object" ||
        interaction === null ||
        !("application_id" in interaction) ||
        !("token" in interaction) ||
        typeof interaction.application_id !== "string" ||
        interaction.application_id !== env.DISCORD_APPLICATION_ID ||
        typeof interaction.token !== "string" ||
        interaction.token.length === 0 ||
        interaction.token.length > 512
      ) {
        return new Response("Invalid interaction", {
          status: 400,
        });
      }

      const applicationId = interaction.application_id;
      const token = interaction.token;

      ctx.waitUntil(
        (async () => {
          try {
            const result = await sendGasAction(env, testMode ? { action: "health_check" } : action);

            const fallback = action.action === "interest"
              ? "参加状態を確認できませんでした。時間をおいて再度お試しください。"
              : "会場判断の結果を確認できませんでした。時間をおいて再度お試しください。";

            const welcomeThreadUrl = !testMode &&
              action.action === "interest" && result.success
              ? result.threadUrl
              : undefined;
            let content = result.message || fallback;
            if (testMode) {
              content = result.success
                ? "✅ 接続テスト成功！操作データをGASで受信しました。"
                : "❌ 接続テストに失敗しました。";
            } else if (welcomeThreadUrl) {
              content = buildInterestWelcomeMessage();
            }

            await updateInteractionResponse(
              applicationId,
              token,
              content,
              welcomeThreadUrl,
            );
          } catch {
            console.error("Interaction processing failed.");
          }
        })(),
      );

      // 本人だけに表示される遅延応答
      return Response.json({
        type: 5,
        data: {
          flags: 64,
        },
      });
    }

    return new Response("Unsupported interaction type", {
      status: 400,
    });
  },
} satisfies ExportedHandler<WorkerEnv>;
