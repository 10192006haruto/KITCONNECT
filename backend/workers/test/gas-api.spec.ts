import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkGasApi,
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
