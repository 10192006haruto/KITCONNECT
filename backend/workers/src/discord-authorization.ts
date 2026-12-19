export interface DiscordAuthorizationEnv {
  DISCORD_GUILD_ID?: string;
  DISCORD_IDEA_CHANNEL_ID?: string;
  DISCORD_OFFICER_CHANNEL_ID?: string;
  DISCORD_PROJECT_CHANNEL_ID?: string;
}

export interface DiscordAuthorizationConfig {
  guildId: string;
  ideaChannelId: string;
  officerChannelId: string;
  projectChannelId: string;
}

export function isDiscordId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9]{17,20}$/.test(value);
}

export function readDiscordAuthorizationConfig(
  env: DiscordAuthorizationEnv,
): DiscordAuthorizationConfig | null {
  const guildId = env.DISCORD_GUILD_ID;
  const ideaChannelId = env.DISCORD_IDEA_CHANNEL_ID;
  const officerChannelId = env.DISCORD_OFFICER_CHANNEL_ID;
  const projectChannelId = env.DISCORD_PROJECT_CHANNEL_ID;

  if (
    !isDiscordId(guildId) ||
    !isDiscordId(ideaChannelId) ||
    !isDiscordId(officerChannelId) ||
    !isDiscordId(projectChannelId)
  ) {
    return null;
  }

  if (
    new Set([
      ideaChannelId,
      officerChannelId,
      projectChannelId,
    ]).size !== 3
  ) {
    return null;
  }

  return {
    guildId,
    ideaChannelId,
    officerChannelId,
    projectChannelId,
  };
}

export type DiscordChannelKind =
  | "idea"
  | "officer"
  | "project"
  | "discussion_thread"
  | "officer_thread"
  | "project_thread";

export type DiscordChannelOperation =
  | "get_channel"
  | "list_messages"
  | "get_message"
  | "edit_message"
  | "send_message"
  | "create_thread"
  | "add_thread_member";

const channelPermissions: Readonly<
  Record<DiscordChannelKind, readonly DiscordChannelOperation[]>
> = {
  idea: [
    "list_messages",
    "send_message",
    "create_thread",
  ],
  officer: [
    "get_channel",
    "list_messages",
    "send_message",
    "create_thread",
  ],
  project: [
    "get_channel",
    "list_messages",
    "get_message",
    "edit_message",
    "send_message",
    "create_thread",
  ],
  discussion_thread: [
    "get_channel",
    "list_messages",
    "send_message",
    "add_thread_member",
  ],
  officer_thread: [
    "get_channel",
    "list_messages",
    "send_message",
  ],
  project_thread: [
    "get_channel",
    "list_messages",
    "send_message",
  ],
};

export function getFixedChannelKind(
  channelId: string,
  config: DiscordAuthorizationConfig,
): DiscordChannelKind | null {
  if (channelId === config.ideaChannelId) return "idea";
  if (channelId === config.officerChannelId) return "officer";
  if (channelId === config.projectChannelId) return "project";

  return null;
}

export function isChannelOperationAllowed(
  kind: DiscordChannelKind,
  operation: DiscordChannelOperation,
): boolean {
  return channelPermissions[kind]?.includes(operation) === true;
}

export function resolveChannelKind(
  channelId: string,
  data: unknown,
  config: DiscordAuthorizationConfig,
  botId?: string,
): DiscordChannelKind | null {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    return null;
  }

  const channel = data as Record<string, unknown>;

  if (
    !isDiscordId(channelId) ||
    channel.id !== channelId ||
    channel.guild_id !== config.guildId
  ) {
    return null;
  }

  const fixedKind = getFixedChannelKind(channelId, config);

  if (fixedKind !== null) {
    return channel.type === 0 ? fixedKind : null;
  }

  if (
    channel.type !== 11 ||
    !isDiscordId(botId) ||
    channel.owner_id !== botId ||
    !isDiscordId(channel.parent_id)
  ) {
    return null;
  }

  const parentKind = getFixedChannelKind(
    channel.parent_id,
    config,
  );

  switch (parentKind) {
    case "idea":
      return "discussion_thread";
    case "officer":
      return "officer_thread";
    case "project":
      return "project_thread";
    default:
      return null;
  }
}
