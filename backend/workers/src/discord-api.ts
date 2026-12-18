import { logDiscordDenial } from "./discord-security-log";

import {
  readDiscordAuthorizationConfig,
  resolveChannelKind,
  isChannelOperationAllowed,
  type DiscordAuthorizationEnv,
} from "./discord-authorization";
import { requestDiscordApi } from "./discord-client";

interface DiscordApiEnv extends DiscordAuthorizationEnv {
  DISCORD_BOT_TOKEN?: string;
  DISCORD_IDEA_CHANNEL_ID?: string;
  GAS_TO_WORKER_SECRET?: string;
  WORKER_GAS_SHARED_SECRET?: string;
}

export async function checkDiscordApi(
  request: Request,
  env: DiscordApiEnv,
  mode: "health" | "messages" = "health",
): Promise<Response> {
  const route =
    mode === "messages" ? "idea_messages" : "discord_health";

  if (request.method !== "GET") {
    logDiscordDenial(
      route, "list_messages", "method_not_allowed", 405,
    );
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET" },
    });
  }

  const secret = env.GAS_TO_WORKER_SECRET || env.WORKER_GAS_SHARED_SECRET;
  const token = env.DISCORD_BOT_TOKEN;
  const config = readDiscordAuthorizationConfig(env);
  const channelId = config?.ideaChannelId;

  if (
    !secret ||
    !/^[0-9a-f]{64}$/.test(secret) ||
    !token ||
    !config ||
    !channelId ||
    !/^\d{17,20}$/.test(channelId)
  ) {
    logDiscordDenial(
      route, "list_messages", "invalid_configuration", 500,
    );
    return new Response("Configuration Error", { status: 500 });
  }

  // GASからの認証情報を確認する
  const authorization = request.headers.get("Authorization");
  const suppliedSecret = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  const encoder = new TextEncoder();

  if (
    !/^[0-9a-f]{64}$/.test(suppliedSecret) ||
    !crypto.subtle.timingSafeEqual(
      encoder.encode(suppliedSecret),
      encoder.encode(secret),
    )
  ) {
    logDiscordDenial(
      route, "list_messages", "unauthorized", 401,
    );
    return new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(request.url);

  const limit = mode === "health"
    ? "1"
    : url.searchParams.get("limit") ?? "100";

  const before = mode === "messages"
    ? url.searchParams.get("before")
    : null;

  if (
    !/^\d{1,3}$/.test(limit) ||
    Number(limit) < 1 ||
    Number(limit) > 100 ||
    (before !== null && !/^\d{17,20}$/.test(before))
  ) {
    logDiscordDenial(
      route, "list_messages", "invalid_parameters", 400,
    );
    return new Response("Invalid parameters", { status: 400 });
  }

  const query = new URLSearchParams({ limit });

  if (before !== null) {
    query.set("before", before);
  }

  try {
    const signal = AbortSignal.timeout(15_000);

    const metadata = await requestDiscordApi(
      token,
      "GET",
      `/channels/${channelId}`,
      undefined,
      signal,
    );

    if (metadata.status !== 200) {
      logDiscordDenial(
        route, "list_messages",
        "channel_lookup_failed", 502, metadata,
      );
      return Response.json(
        {
          success: false,
          discord_status: metadata.status,
          discord_code: metadata.code,
          message_count: null,
        },
        {
          status: 502,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const kind = resolveChannelKind(
      channelId,
      metadata.data,
      config,
    );

    if (
      kind !== "idea" ||
      !isChannelOperationAllowed(kind, "list_messages")
    ) {
      logDiscordDenial(
        route, "list_messages", "channel_not_allowed", 403,
      );
      return Response.json(
        { success: false, error: "forbidden_channel" },
        {
          status: 403,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const response = await requestDiscordApi(
      token,
      "GET",
      `/channels/${channelId}/messages?${query.toString()}`,
      undefined,
      signal,
    );

    const data = response.data;
    const discordCode = response.code;
    const success =
      response.status === 200 && Array.isArray(data);

    if (mode === "messages" && response.status === 200 && Array.isArray(data)) {
      const messages = data.map((message) => ({
        id: message.id,
        author: {
          id: message.author.id,
          bot: message.author.bot,
          system: message.author.system,
        },
        content: message.content,
        type: message.type,
        webhook_id: message.webhook_id,
        timestamp: message.timestamp,
      }));

      return Response.json(messages, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    return Response.json(
      {
        success,
        discord_status: response.status,
        discord_code: discordCode,
        message_count: success ? data.length : null,
      },
      {
        status: success ? 200 : 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    logDiscordDenial(
      route, "list_messages", "discord_request_failed", 502,
    );
    return Response.json(
      { success: false, error: "Discord API request failed" },
      { status: 502 },
    );
  }
}
