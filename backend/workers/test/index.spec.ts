import { env, SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import worker from "../src/index";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

const endpoint = "https://example.com/interactions";

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// テスト専用の鍵ペアと署名を生成する
async function createSignedRequest(
  body: string,
  actualBody = body,
) {
  const keys = await crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"],
  ) as CryptoKeyPair;

  const publicKey = bytesToHex(
    await crypto.subtle.exportKey("raw", keys.publicKey),
  );

  const timestamp = Math.floor(Date.now() / 1000).toString();

  const signature = bytesToHex(
    await crypto.subtle.sign(
      { name: "Ed25519" },
      keys.privateKey,
      new TextEncoder().encode(timestamp + body),
    ),
  );

  const request = new IncomingRequest(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Signature-Ed25519": signature,
      "X-Signature-Timestamp": timestamp,
    },
    body: actualBody,
  });

  const testEnv = {
    ...env,
    DISCORD_PUBLIC_KEY: publicKey,
  };

  return { request, testEnv };
}

describe("KITCONNECT Worker", () => {
  it("既存の接続確認に応答する", async () => {
    const response = await SELF.fetch("https://example.com/");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("Hello World!");
  });

  it("存在しないパスに404を返す", async () => {
    const response = await SELF.fetch("https://example.com/unknown");

    expect(response.status).toBe(404);
  });

  it("GET /interactionsを拒否する", async () => {
    const response = await SELF.fetch(endpoint);

    expect(response.status).toBe(405);
  });

  it("署名のないリクエストを拒否する", async () => {
    const { testEnv } = await createSignedRequest('{"type":1}');

    const request = new IncomingRequest(endpoint, {
      method: "POST",
      body: '{"type":1}',
    });

    const response = await worker.fetch(request, testEnv);

    expect(response.status).toBe(401);
  });

  it("不正な署名を拒否する", async () => {
    const { request, testEnv } =
      await createSignedRequest('{"type":1}');

    request.headers.set(
      "X-Signature-Ed25519",
      "00".repeat(64),
    );

    const response = await worker.fetch(request, testEnv);

    expect(response.status).toBe(401);
  });

  it("改ざんされた本文を拒否する", async () => {
    const { request, testEnv } = await createSignedRequest(
      '{"type":1}',
      '{"type":3}',
    );

    const response = await worker.fetch(request, testEnv);

    expect(response.status).toBe(401);
  });

  it("正しい署名のPINGにPONGを返す", async () => {
    const { request, testEnv } =
      await createSignedRequest('{"type":1}');

    const response = await worker.fetch(request, testEnv);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ type: 1 });
  });

  it("未対応のInteractionを拒否する", async () => {
    const { request, testEnv } =
      await createSignedRequest('{"type":99}');

    const response = await worker.fetch(request, testEnv);

    expect(response.status).toBe(400);
  });
});
