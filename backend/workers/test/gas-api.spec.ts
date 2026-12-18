import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkGasApi,
  sendGasAction,
  signGasPayload,
} from "../src/gas-api";

const env = {
  GAS_WEB_APP_URL: "https://script.google.com/macros/s/test/exec",
  INTERNAL_SHARED_SECRET: "test-secret",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GAS API", () => {
  it("正しいHMAC-SHA256署名を生成する", async () => {
    const signature = await signGasPayload(
      1700000000000,
      '{"action":"health_check"}',
      "test-secret",
    );

    expect(signature).toBe(
      "e63c73f1eed1670e61346dab41599e596b9beafaab43de561d03b075560372e5",
    );
  });

  it("設定不足を検知する", async () => {
    expect(await checkGasApi({})).toEqual({
      success: false,
      code: "CONFIG_ERROR",
    });
  });

  it("不正な接続先URLを拒否する", async () => {
    expect(await checkGasApi({
      ...env,
      GAS_WEB_APP_URL: "https://example.com",
    })).toEqual({
      success: false,
      code: "INVALID_ENDPOINT",
    });
  });

  it("GASからの正常応答を受理する", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        code: "OK",
      }),
    );

    vi.stubGlobal("fetch", mockFetch);

    expect(await checkGasApi(env)).toEqual({
      success: true,
      code: "OK",
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("Googleの正規リダイレクトを許可する", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: {
            Location: "https://script.googleusercontent.com/macros/echo",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          code: "OK",
        }),
      );

    vi.stubGlobal("fetch", mockFetch);

    expect(await checkGasApi(env)).toEqual({
      success: true,
      code: "OK",
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1][1].method).toBe("GET");
    expect(mockFetch.mock.calls[1][1].body).toBeUndefined();
  });

  it("不正なリダイレクトを拒否する", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: {
          Location: "https://example.com",
        },
      }),
    );

    vi.stubGlobal("fetch", mockFetch);

    expect(await checkGasApi(env)).toEqual({
      success: false,
      code: "INVALID_REDIRECT",
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("GAS側の認証拒否を検知する", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({
        success: false,
        code: "INVALID_SIGNATURE",
      }),
    ));

    expect(await checkGasApi(env)).toEqual({
      success: false,
      code: "GAS_REJECTED",
    });
  });

  it("通信障害を検知する", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(
      new Error("Network error"),
    ));

    expect(await checkGasApi(env)).toEqual({
      success: false,
      code: "GAS_CONNECTION_ERROR",
    });
  });
});


describe("Venue decision GAS API", () => {
  const payload = {
    action: "venue_required" as const,
    idea_id: "1234567890123456789",
    user_id: "2234567890123456789",
    guild_id: "3234567890123456789",
    interaction_id: "4234567890123456789",
  };

  it.each([
    {
      success: true,
      code: "OK",
      message: "会場判断を記録しました。",
    },
    {
      success: true,
      code: "ALREADY_DECIDED",
      message: "すでに判断済みです。",
    },
    {
      success: false,
      code: "FORBIDDEN",
      message: "役員のみ操作できます。",
    },
    {
      success: false,
      code: "VENUE_DECISION_FAILED",
      message: "会場判断に失敗しました。",
    },
  ])("会場判断の結果を維持する：$code", async (result) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json(result),
    ));

    expect(await sendGasAction(env, payload)).toEqual(result);
  });

  it.each([
    { success: true, code: "UNKNOWN", message: "unknown" },
    { success: true, code: "OK" },
    { success: true, code: "OK", message: "" },
    { success: true, code: "OK", message: "a".repeat(2001) },
    { success: "true", code: "OK", message: "invalid" },
    { success: false, code: "FORBIDDEN" },
  ])("不正な会場判断レスポンスを拒否する：%j", async (result) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json(result),
    ));

    expect(await sendGasAction(env, payload)).toEqual({
      success: false,
      code: "GAS_REJECTED",
    });
  });

  it("議論参加ではALREADY_DECIDEDを成功として扱わない", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        code: "ALREADY_DECIDED",
        message: "already decided",
      }),
    ));

    expect(await sendGasAction(env, {
      ...payload,
      action: "interest",
    })).toEqual({
      success: false,
      code: "GAS_REJECTED",
    });
  });

  it("接続確認ではALREADY_DECIDEDを成功として扱わない", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        code: "ALREADY_DECIDED",
      }),
    ));

    expect(await checkGasApi(env)).toEqual({
      success: false,
      code: "GAS_REJECTED",
    });
  });
});
