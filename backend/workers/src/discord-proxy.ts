import { logDiscordDenial } from "./discord-security-log";
import type { DiscordOperation } from "./discord-operation";
import {
  getFixedChannelKind,
  isChannelOperationAllowed,
  isDiscordId,
  readDiscordAuthorizationConfig,
  resolveChannelKind,
} from "./discord-authorization";

import type {
  DiscordAuthorizationEnv,
  DiscordChannelKind,
} from "./discord-authorization";

import {
  requestDiscordApi,
} from "./discord-client";

import type {
  DiscordApiResult,
} from "./discord-client";

import {
  classifyDiscordOperation,
} from "./discord-operation";

import {
  isRecord,
  isValidMessagePayload,
  isValidProjectEditPayload,
  isValidThreadPayload,
} from "./discord-payload";

interface DiscordProxyEnv extends DiscordAuthorizationEnv {
  GAS_TO_WORKER_SECRET?: string;
  WORKER_GAS_SHARED_SECRET?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_IDEA_STICKER_IDS?: string;
  DISCORD_PROJECT_STICKER_IDS?: string;
  DISCORD_PROJECT_STICKER_ID?: string;
}

type DiscordRequest = {
  method: "GET" | "POST" | "PUT" | "PATCH";
  path: string;
  payload?: object;
};

function jsonError(
  error: string,
  status: number,
): Response {
  return Response.json(
    { error },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

function discordResponse(
  result: DiscordApiResult,
): Response {
  return Response.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}

function deny(
  reason: Parameters<typeof logDiscordDenial>[2],
  operation: DiscordOperation["kind"],
): Response {
  logDiscordDenial(
    "discord_proxy", operation, reason, 403,
  );
  return jsonError("discord_operation_forbidden", 403);
}

export async function handleDiscordRequest(
  request: Request,
  env: DiscordProxyEnv,
): Promise<Response> {
  if (request.method !== "POST") {
    logDiscordDenial(
      "discord_proxy", "unknown", "method_not_allowed", 405,
    );
    return Response.json(
      { error: "method_not_allowed" },
      {
        status: 405,
        headers: {
          Allow: "POST",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const secret =
    env.GAS_TO_WORKER_SECRET ||
    env.WORKER_GAS_SHARED_SECRET;

  const token = env.DISCORD_BOT_TOKEN;

  if (!secret || !token) {
    logDiscordDenial("discord_proxy", "unknown", "invalid_configuration", 503);
    return jsonError("worker_not_configured", 503);
  }

  if (!isAuthorized(request, secret)) {
    logDiscordDenial("discord_proxy", "unknown", "unauthorized", 401);
    return jsonError("unauthorized", 401);
  }

  let operation: unknown;

  try {
    operation = await request.json();
  } catch {
    logDiscordDenial("discord_proxy", "unknown", "invalid_json", 400);
    return jsonError("invalid_json", 400);
  }

  if (!isDiscordRequest(operation)) {
    logDiscordDenial("discord_proxy", "unknown", "invalid_discord_request", 400);
    return jsonError("invalid_discord_request", 400);
  }

  const { method, path, payload } = operation;
  const target = classifyDiscordOperation(method, path);

  if (!target) {
    logDiscordDenial("discord_proxy", "unknown", "invalid_discord_request", 400);
    return jsonError("invalid_discord_request", 400);
  }

  const config = readDiscordAuthorizationConfig(env);

  if (!config) {
    logDiscordDenial(
      "discord_proxy", target.kind,
      "invalid_configuration", 503,
    );

    return jsonError("worker_not_configured", 503);
  }

  const signal = AbortSignal.timeout(15_000);

  try {
    if (target.kind === "get_bot") {
      return discordResponse(
        await requestDiscordApi(
          token, method, path, payload, signal,
        ),
      );
    }

    if (target.kind === "get_guild_member") {
      if (target.guildId !== config.guildId) {
        return deny("guild_not_allowed", target.kind);
      }

      return discordResponse(
        await requestDiscordApi(
          token, method, path, payload, signal,
        ),
      );
    }

    const channelId = target.channelId;

    const fixedKind = getFixedChannelKind(
      channelId,
      config,
    );

    if (
      fixedKind &&
      !isChannelOperationAllowed(fixedKind, target.kind)
    ) {
      return deny("operation_not_allowed", target.kind);
    }

    const channelResult = await requestDiscordApi(
      token,
      "GET",
      `/channels/${channelId}`,
      undefined,
      signal,
    );

    if (channelResult.status !== 200) {
      const upstreamError = channelResult.status >= 400;

      logDiscordDenial(
        "discord_proxy", target.kind,
        "channel_lookup_failed",
        upstreamError ? 200 : 502,
        channelResult,
      );

      if (!upstreamError) {
        return jsonError("discord_request_failed", 502);
      }

      return discordResponse({
        ...channelResult,
        data: null,
      });
    }

    let botId: string | undefined;

    if (!fixedKind) {
      const data = channelResult.data;

      if (
        !isRecord(data) ||
        data.id !== channelId ||
        data.guild_id !== config.guildId ||
        data.type !== 11 ||
        !isDiscordId(data.parent_id) ||
        !getFixedChannelKind(data.parent_id, config)
      ) {
        return deny("thread_scope_not_allowed", target.kind);
      }

      const botResult = await requestDiscordApi(
        token,
        "GET",
        "/users/@me",
        undefined,
        signal,
      );

      if (
        botResult.status !== 200 ||
        !isRecord(botResult.data) ||
        !isDiscordId(botResult.data.id) ||
        botResult.data.bot !== true
      ) {
        logDiscordDenial(
          "discord_proxy", target.kind,
          "bot_lookup_failed", 502, botResult,
        );
        return jsonError("bot_lookup_failed", 502);
      }

      botId = botResult.data.id;
    }

    const kind = resolveChannelKind(
      channelId,
      channelResult.data,
      config,
      botId,
    );

    if (!kind) {
      return deny("channel_not_allowed", target.kind);
    }

    if (!isChannelOperationAllowed(kind, target.kind)) {
      return deny("operation_not_allowed", target.kind);
    }

    if (
      target.kind === "create_thread" &&
      !isValidThreadPayload(payload)
    ) {
      return deny("invalid_thread_payload", target.kind);
    }

    if (
      target.kind === "send_message" &&
      !isValidMessagePayload(kind, payload, channelId, config.ideaChannelId)
    ) {
      return deny("invalid_message_payload", target.kind);
    }

    if (target.kind === "get_channel") {
      return discordResponse(channelResult);
    }

    if (target.kind === "edit_message") {
      if (!isValidProjectEditPayload(payload) || !target.messageId) {
        return deny("invalid_message_payload", target.kind);
      }
      const existing = await requestDiscordApi(token, "GET", path, undefined, signal);
      const botResult = await requestDiscordApi(token, "GET", "/users/@me", undefined, signal);
      const projectThread = await requestDiscordApi(token, "GET", `/channels/${target.messageId}`, undefined, signal);
      const current = existing.data;
      const bot = botResult.data;
      if (existing.status !== 200 || !isRecord(current) ||
          current.id !== target.messageId || current.channel_id !== channelId ||
          !isRecord(current.author) || !isRecord(bot) || botResult.status !== 200 ||
          bot.bot !== true || !isDiscordId(bot.id) || current.author.id !== bot.id ||
          current.webhook_id || !isRecord(payload) ||
          !isValidProjectEditPayload({ content: current.content, allowed_mentions: { parse: [] } }) ||
          typeof current.content !== "string" || typeof payload.content !== "string" ||
          current.content.split("\n", 1)[0] !== payload.content.split("\n", 1)[0] ||
          projectThread.status !== 200 ||
          resolveChannelKind(target.messageId, projectThread.data, config, bot.id) !== "project_thread") {
        return deny("operation_not_allowed", target.kind);
      }
    }

    const stickerId = target.kind === "send_message"
      ? selectCelebrationSticker(kind, env)
      : undefined;
    const result = await requestDiscordApi(
      token, method, path,
      stickerId ? { ...payload, sticker_ids: [stickerId] } : payload,
      signal,
    );

    // A definite client-side sticker rejection must not prevent the idea or
    // project itself from being published. Do not retry on uncertain failures.
    if (stickerId && (result.status === 400 ||
      (result.status === 404 && result.code === 10060))) {
      console.warn(JSON.stringify({
        event: "celebration_sticker_rejected",
        status: result.status,
        discord_code: result.code,
      }));
      return discordResponse(
        await requestDiscordApi(token, method, path, payload, signal),
      );
    }

    return discordResponse(result);
  } catch {
    logDiscordDenial(
      "discord_proxy", target.kind,
      "discord_request_failed", 502,
    );
    return jsonError("discord_request_failed", 502);
  }
}

function selectCelebrationSticker(
  kind: DiscordChannelKind,
  env: DiscordProxyEnv,
): string | undefined {
  let configuredIds: string | undefined;
  if (kind === "idea") {
    configuredIds = env.DISCORD_IDEA_STICKER_IDS;
  } else if (kind === "project") {
    configuredIds = env.DISCORD_PROJECT_STICKER_IDS || env.DISCORD_PROJECT_STICKER_ID;
  } else {
    return undefined;
  }

  const ids = [...new Set(
    (configuredIds ?? "")
      .split(",")
      .map(id => id.trim())
      .filter(isDiscordId),
  )];
  return ids.length > 0 ? ids[Math.floor(Math.random() * ids.length)] : undefined;
}

function isAuthorized(
  request: Request,
  secret: string,
): boolean {
  const encoder = new TextEncoder();
  const expected = encoder.encode(`Bearer ${secret}`);
  const actual = encoder.encode(
    request.headers.get("Authorization") ?? "",
  );

  return actual.length === expected.length &&
    crypto.subtle.timingSafeEqual(actual, expected);
}

function isDiscordRequest(
  value: unknown,
): value is DiscordRequest {
  if (!isRecord(value)) {
    return false;
  }

  const { method, path, payload } = value;

  if (
    (method !== "GET" &&
      method !== "POST" &&
      method !== "PUT" &&
      method !== "PATCH") ||
    typeof path !== "string" ||
    /\s/.test(path)
  ) {
    return false;
  }

  return method === "POST" || method === "PATCH"
    ? isRecord(payload)
    : payload === undefined;
}
