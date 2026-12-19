import type { DiscordOperation } from "./discord-operation";

type SecurityRoute =
  | "discord_proxy"
  | "idea_messages"
  | "discord_health";

type SecurityOperation =
  | DiscordOperation["kind"]
  | "unknown";

type SecurityReason =
  | "invalid_configuration"
  | "unauthorized"
  | "method_not_allowed"
  | "invalid_json"
  | "invalid_discord_request"
  | "invalid_parameters"
  | "guild_not_allowed"
  | "operation_not_allowed"
  | "thread_scope_not_allowed"
  | "channel_not_allowed"
  | "invalid_thread_payload"
  | "invalid_message_payload"
  | "channel_lookup_failed"
  | "bot_lookup_failed"
  | "discord_request_failed";

export function logDiscordDenial(
  route: SecurityRoute,
  operation: SecurityOperation,
  reason: SecurityReason,
  status: number,
  upstream?: {
    status: number;
    code: number | null;
  },
): void {
  console.warn(JSON.stringify({
    event: "discord_authorization_denied",
    route,
    operation,
    reason,
    status,
    ...(upstream ? {
      discord_status: upstream.status,
      discord_code: upstream.code,
    } : {}),
  }));
}
