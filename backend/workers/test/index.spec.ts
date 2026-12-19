import {
  env,
  SELF,
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { describe, it, expect, vi, afterEach } from "vitest";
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
  timestamp = Math.floor(Date.now() / 1000).toString(),
) {
  const keys = await crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"],
  ) as CryptoKeyPair;

  const publicKey = bytesToHex(
    await crypto.subtle.exportKey("raw", keys.publicKey) as ArrayBuffer,
  );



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

    const response = await worker.fetch(request, testEnv, createExecutionContext());

    expect(response.status).toBe(401);
  });

  it("不正な署名を拒否する", async () => {
    const { request, testEnv } =
      await createSignedRequest('{"type":1}');

    request.headers.set(
      "X-Signature-Ed25519",
      "00".repeat(64),
    );

    const response = await worker.fetch(request, testEnv, createExecutionContext());

    expect(response.status).toBe(401);
  });

  it("改ざんされた本文を拒否する", async () => {
    const { request, testEnv } = await createSignedRequest(
      '{"type":1}',
      '{"type":3}',
    );

    const response = await worker.fetch(request, testEnv, createExecutionContext());

    expect(response.status).toBe(401);
  });

  it("正しい署名のPINGにPONGを返す", async () => {
    const { request, testEnv } =
      await createSignedRequest('{"type":1}');

    const response = await worker.fetch(request, testEnv, createExecutionContext());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ type: 1 });
  });

  it("未対応のInteractionを拒否する", async () => {
    const { request, testEnv } =
      await createSignedRequest('{"type":99}');

    const response = await worker.fetch(request, testEnv, createExecutionContext());

    expect(response.status).toBe(400);
  });
});

const ideaId = "1234567890123456789";
const userId = "2234567890123456789";
const guildId = "3234567890123456789";
const interactionId = "4234567890123456789";
const applicationId = "5234567890123456789";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function createButtonRequest(
  action = "interest",
  timestamp = Math.floor(Date.now() / 1000).toString(),
) {
  const body = JSON.stringify({
    type: 3,
    id: interactionId,
    application_id: applicationId,
    guild_id: guildId,
    token: "test-token",
    member: {
      user: { id: userId },
    },
    data: {
      component_type: 2,
      custom_id: `${action}:${ideaId}`,
    },
  });

  const { request, testEnv } =
    await createSignedRequest(body, body, timestamp);

  return {
    request,
    testEnv: {
      ...testEnv,
      INTERACTIONS_TEST_MODE: "true",
      DISCORD_GUILD_ID: guildId,
      DISCORD_APPLICATION_ID: applicationId,
      GAS_WEB_APP_URL:
        "https://script.google.com/macros/s/test/exec",
      INTERNAL_SHARED_SECRET: "test-secret",
    },
  };
}

describe("Button Interactions", () => {
  it.each([
    "interest",
    "venue_required",
    "venue_not_required",
  ])("%s を正常に転送する", async (action) => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          code: "OK",
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 204 }),
      );

    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } =
      await createButtonRequest(action);

    const ctx = createExecutionContext();

    const response = await worker.fetch(request, testEnv, ctx);

    expect(await response.json()).toEqual({
      type: 5,
      data: { flags: 64 },
    });

    await waitOnExecutionContext(ctx);

    expect(mockFetch).toHaveBeenCalledTimes(2);

    const sentBody = JSON.parse(
      mockFetch.mock.calls[0][1].body,
    );

    expect(JSON.parse(sentBody.payload)).toEqual({ action: "health_check" });

    expect(sentBody.signature).toMatch(/^[0-9a-f]{64}$/);

    const notification = JSON.parse(
      mockFetch.mock.calls[1][1].body,
    );

    expect(notification.content).toContain("接続テスト成功");
  });

  it.each([
    {
      action: "venue_required",
      result: {
        success: true,
        code: "OK",
        message: "会場を借りると記録しました。",
      },
    },
    {
      action: "venue_not_required",
      result: {
        success: true,
        code: "OK",
        message: "会場を借りないと記録しました。",
      },
    },
    {
      action: "venue_required",
      result: {
        success: true,
        code: "ALREADY_DECIDED",
        message: "会場判断はすでに記録されています。",
      },
    },
    {
      action: "venue_required",
      result: {
        success: false,
        code: "FORBIDDEN",
        message: "役員のみ操作できます。",
      },
    },
    {
      action: "venue_not_required",
      result: {
        success: false,
        code: "VENUE_DECISION_FAILED",
        message: "会場判断を記録できませんでした。",
      },
    },
  ])("通常モードで会場判断を処理する：$action / $result.code", async ({ action, result }) => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(Response.json(result))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest(action);
    testEnv.INTERACTIONS_TEST_MODE = "false";

    const ctx = createExecutionContext();
    const response = await worker.fetch(request, testEnv, ctx);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      type: 5,
      data: { flags: 64 },
    });

    await waitOnExecutionContext(ctx);

    expect(mockFetch).toHaveBeenCalledTimes(2);

    const sentBody = JSON.parse(mockFetch.mock.calls[0][1].body);

    expect(JSON.parse(sentBody.payload)).toEqual({
      action,
      idea_id: ideaId,
      user_id: userId,
      guild_id: guildId,
      interaction_id: interactionId,
    });

    expect(sentBody.signature).toMatch(/^[0-9a-f]{64}$/);

    const expectedSignature = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("test-secret"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );

    expect(sentBody.signature).toBe(bytesToHex(
      await crypto.subtle.sign(
        "HMAC",
        expectedSignature,
        new TextEncoder().encode(
          `${sentBody.timestamp}.${sentBody.payload}`,
        ),
      ),
    ));

    expect(mockFetch.mock.calls[1][0]).toBe(
      `https://discord.com/api/v10/webhooks/${applicationId}/test-token/messages/@original`,
    );

    expect(mockFetch.mock.calls[1][1].method).toBe("PATCH");

    expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({
      content: result.message,
      allowed_mentions: { parse: [] },
    });
  });

  it("動作モードが未設定の場合は会場判断を転送しない", async () => {
    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest("venue_required");

    const disabledEnv = {
      ...testEnv,
      INTERACTIONS_TEST_MODE: undefined,
    };

    const response = await worker.fetch(
      request,
      disabledEnv,
      createExecutionContext(),
    );

    expect(await response.json()).toMatchObject({
      type: 4,
      data: { flags: 64 },
    });

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("会場判断の通信障害時に専用メッセージを通知する", async () => {
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest("venue_required");
    testEnv.INTERACTIONS_TEST_MODE = "false";

    const ctx = createExecutionContext();
    const response = await worker.fetch(request, testEnv, ctx);

    expect(await response.json()).toEqual({
      type: 5,
      data: { flags: 64 },
    });

    await waitOnExecutionContext(ctx);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mockFetch.mock.calls[1][1].body).content)
      .toContain("会場判断の結果を確認できませんでした");
  });

  it.each([
    { success: true, code: "OK", message: "議論用スレッドはこちらです。\nhttps://discord.com/channels/123/456" },
    { success: false, code: "THREAD_NOT_FOUND", message: "議論用スレッドが見つかりませんでした。" },
  ])("通常モードでGASの結果を本人に通知する：$code", async (result) => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(Response.json(result))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", mockFetch);
    const { request, testEnv } = await createButtonRequest();
    testEnv.INTERACTIONS_TEST_MODE = "false";
    const ctx = createExecutionContext();
    const response = await worker.fetch(request, testEnv, ctx);
    expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });
    await waitOnExecutionContext(ctx);
    expect(JSON.parse(mockFetch.mock.calls[1][1].body).content).toBe(result.message);
  });

  it.each([
    [0, "🎉 ようこそ！waiwaiの世界へ！！！"],
    [0.99, "👀 おっ、君も気になっちゃったか〜！"],
  ])("参加成功時は本人へ歓迎文とリンクボタンを返す：%s", async (randomValue, title) => {
    const random = vi.spyOn(Math, "random").mockReturnValue(randomValue);
    try {
      const threadUrl = `https://discord.com/channels/${guildId}/${ideaId}`;
      const mockFetch = vi.fn()
        .mockResolvedValueOnce(Response.json({
          success: true, code: "OK", message: "参加成功", thread_url: threadUrl,
        }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", mockFetch);
      const { request, testEnv } = await createButtonRequest();
      testEnv.INTERACTIONS_TEST_MODE = "false";
      const ctx = createExecutionContext();
      const response = await worker.fetch(request, testEnv, ctx);
      expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });
      await waitOnExecutionContext(ctx);

      const body = JSON.parse(mockFetch.mock.calls[1][1].body);
      expect(body.content).toContain(`# ${title}`);
      expect(body.content).toContain("ちょっと話を聞くだけでも大歓迎");
      expect(body.allowed_mentions).toEqual({ parse: [] });
      expect(body.components).toEqual([{
        type: 1,
        components: [{
          type: 2,
          style: 5,
          label: "さっそく混ざりに行く！！",
          emoji: { name: "🚀" },
          url: threadUrl,
        }],
      }]);
    } finally {
      random.mockRestore();
    }
  });

  it.each([
    "https://example.com/channels/123/456",
    `https://discord.com/channels/${userId}/${ideaId}`,
    `https://discord.com/channels/${guildId}/${userId}`,
    `https://discord.com/channels/${guildId}/${ideaId}?redirect=1`,
  ])("想定外のスレッドURLはリンクボタンに使用しない：%s", async (threadUrl) => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(Response.json({
        success: true, code: "OK", message: "参加成功", thread_url: threadUrl,
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", mockFetch);
    const { request, testEnv } = await createButtonRequest();
    testEnv.INTERACTIONS_TEST_MODE = "false";
    const ctx = createExecutionContext();
    const response = await worker.fetch(request, testEnv, ctx);
    expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });
    await waitOnExecutionContext(ctx);
    const body = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(body.content).toContain("参加状態を確認できませんでした");
    expect(body.components).toBeUndefined();
  });

  it("対象外のサーバーを拒否する", async () => {
    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest();
    testEnv.DISCORD_GUILD_ID = "9999999999999999999";

    const response = await worker.fetch(
      request,
      testEnv,
      createExecutionContext(),
    );

    expect(response.status).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("対象外のアプリケーションを拒否する", async () => {
    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest();
    testEnv.DISCORD_APPLICATION_ID = "9999999999999999999";

    const response = await worker.fetch(
      request,
      testEnv,
      createExecutionContext(),
    );

    expect(response.status).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("期限切れのリクエストを拒否する", async () => {
    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest(
      "interest",
      "1000000000",
    );

    const response = await worker.fetch(
      request,
      testEnv,
      createExecutionContext(),
    );

    expect(response.status).toBe(401);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("GASとの通信失敗を通知する", async () => {
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(
        new Response(null, { status: 204 }),
      );

    vi.stubGlobal("fetch", mockFetch);

    const { request, testEnv } = await createButtonRequest();
    const ctx = createExecutionContext();

    const response = await worker.fetch(request, testEnv, ctx);

    expect(await response.json()).toMatchObject({
      type: 5,
      data: { flags: 64 },
    });

    await waitOnExecutionContext(ctx);

    expect(mockFetch).toHaveBeenCalledTimes(2);

    const notification = JSON.parse(
      mockFetch.mock.calls[1][1].body,
    );

    expect(notification.content).toContain("失敗");
  });
});
