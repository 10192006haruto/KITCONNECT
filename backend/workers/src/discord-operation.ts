import type {
  DiscordChannelOperation,
} from "./discord-authorization";

export type DiscordOperation =
  | { kind: "get_bot" }
  | {
      kind: "get_guild_member";
      guildId: string;
      userId: string;
    }
  | {
      kind: DiscordChannelOperation;
      channelId: string;
      messageId?: string;
      userId?: string;
    };

const id = "([0-9]{17,20})";
const channel = `/channels/${id}`;

export function classifyDiscordOperation(
  method: string,
  path: string,
): DiscordOperation | null {
  let match: RegExpExecArray | null;

  if (method === "GET") {
    if (path === "/users/@me") {
      return { kind: "get_bot" };
    }

    match = new RegExp(`^${channel}$`).exec(path);

    if (match) {
      return {
        kind: "get_channel",
        channelId: match[1],
      };
    }

    match = new RegExp(
      `^${channel}/messages\\?limit=(?:100|[1-9][0-9]?)(?:&before=[0-9]{17,20})?$`,
    ).exec(path);

    if (match) {
      return {
        kind: "list_messages",
        channelId: match[1],
      };
    }

    match = new RegExp(`^${channel}/messages/${id}$`).exec(path);
    if (match) {
      return { kind: "get_message", channelId: match[1], messageId: match[2] };
    }

    match = new RegExp(
      `^/guilds/${id}/members/${id}$`,
    ).exec(path);

    if (match) {
      return {
        kind: "get_guild_member",
        guildId: match[1],
        userId: match[2],
      };
    }
  }

  if (method === "POST") {
    match = new RegExp(
      `^${channel}/messages$`,
    ).exec(path);

    if (match) {
      return {
        kind: "send_message",
        channelId: match[1],
      };
    }

    match = new RegExp(
      `^${channel}/messages/${id}/threads$`,
    ).exec(path);

    if (match) {
      return {
        kind: "create_thread",
        channelId: match[1],
        messageId: match[2],
      };
    }
  }

  if (method === "PATCH") {
    match = new RegExp(`^${channel}/messages/${id}$`).exec(path);
    if (match) {
      return { kind: "edit_message", channelId: match[1], messageId: match[2] };
    }
  }

  if (method === "PUT") {
    match = new RegExp(
      `^${channel}/thread-members/${id}$`,
    ).exec(path);

    if (match) {
      return {
        kind: "add_thread_member",
        channelId: match[1],
        userId: match[2],
      };
    }
  }

  return null;
}
