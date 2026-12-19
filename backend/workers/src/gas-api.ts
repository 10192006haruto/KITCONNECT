import type { IdeaInteraction } from "./interaction";

type GasPayload =
  | { action: "health_check" }
  | IdeaInteraction;

interface GasEnv {
  GAS_WEB_APP_URL?: string;
  INTERNAL_SHARED_SECRET?: string;
}

// HMAC-SHA256による署名の生成
export async function signGasPayload(
  timestamp: number,
  payload: string,
  secret: string,
): Promise<string> {
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${payload}`),
  );

  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// GASへの接続確認
export async function checkGasApi(env: GasEnv) {
  return sendGasAction(env, {
    action: "health_check",
  });
}

export async function sendGasAction(
  env: GasEnv,
  data: GasPayload,
): Promise<{ success: boolean; code: string; message?: string; threadUrl?: string }> {
  const url = env.GAS_WEB_APP_URL;
  const secret = env.INTERNAL_SHARED_SECRET;

  if (!url || !secret) {
    return {
      success: false,
      code: "CONFIG_ERROR",
    };
  }

  try {
    const endpoint = new URL(url);

    if (
      endpoint.origin !== "https://script.google.com" ||
      endpoint.username ||
      endpoint.password ||
      !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(
        endpoint.pathname,
      ) ||
      endpoint.search ||
      endpoint.hash
    ) {
      return {
        success: false,
        code: "INVALID_ENDPOINT",
      };
    }

    const timestamp = Date.now();

    const payload = JSON.stringify(data);

    const signature = await signGasPayload(
      timestamp,
      payload,
      secret,
    );

    const signal = AbortSignal.timeout(15000);

    let response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        timestamp,
        payload,
        signature,
      }),
      redirect: "manual",
      signal,
    });

    // GASのContentServiceによるリダイレクトへの対応
    if ([302, 303].includes(response.status)) {
      const location = response.headers.get("Location");

      if (!location) {
        return {
          success: false,
          code: "INVALID_REDIRECT",
        };
      }

      const redirectUrl = new URL(location);

      if (
        redirectUrl.origin !==
          "https://script.googleusercontent.com" ||
        redirectUrl.username ||
        redirectUrl.password
      ) {
        return {
          success: false,
          code: "INVALID_REDIRECT",
        };
      }

      // 署名付きPOST本文は再送信しない
      response = await fetch(redirectUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal,
      });
    }

    if (!response.ok) {
      return {
        success: false,
        code: "GAS_HTTP_ERROR",
      };
    }

    const result = await response.json() as {
      success?: boolean;
      code?: string;
      message?: string;
      thread_url?: string;
    };

    const isVenueAction =
      data.action === "venue_required" ||
      data.action === "venue_not_required";

    if (
      (data.action === "interest" || isVenueAction) &&
      typeof result.success === "boolean" &&
      typeof result.code === "string" &&
      typeof result.message === "string" &&
      result.message.length > 0 &&
      result.message.length <= 2000 &&
      (
        !result.success ||
        result.code === "OK" ||
        (isVenueAction && result.code === "ALREADY_DECIDED")
      )
    ) {
      const base = {
        success: result.success,
        code: result.code,
        message: result.message,
      };
      if (data.action === "interest" && result.success && result.thread_url !== undefined) {
        // The public discussion thread is created from its source message.
        const expectedUrl = `https://discord.com/channels/${data.guild_id}/${data.idea_id}`;
        if (result.thread_url !== expectedUrl) {
          return { success: false, code: "GAS_REJECTED" };
        }
        return { ...base, threadUrl: expectedUrl };
      }
      return base;
    }
    if (
      isVenueAction ||
      result.success !== true ||
      result.code !== "OK"
    ) {
      return {
        success: false,
        code: "GAS_REJECTED",
      };
    }

    return {
      success: true,
      code: "OK",
    };
  } catch {
    return {
      success: false,
      code: "GAS_CONNECTION_ERROR",
    };
  }
}
