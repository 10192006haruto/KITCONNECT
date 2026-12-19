import { describe, expect, it } from "vitest";

import {
  isDiscordId,
  readDiscordAuthorizationConfig,
  getFixedChannelKind,
  isChannelOperationAllowed,
  resolveChannelKind,
} from "../src/discord-authorization";

import type {
  DiscordChannelKind,
  DiscordChannelOperation,
} from "../src/discord-authorization";

const guildId = "1582692748551651350";
const ideaId = "1582692748551651351";
const officerId = "1582692748551651352";
const projectId = "1582692748551651353";
const threadId = "1582692748551651354";
const botId = "1582692748551651355";
const otherId = "1582692748551651356";

const env = {
  DISCORD_GUILD_ID: guildId,
  DISCORD_IDEA_CHANNEL_ID: ideaId,
  DISCORD_OFFICER_CHANNEL_ID: officerId,
  DISCORD_PROJECT_CHANNEL_ID: projectId,
};

const config = {
  guildId,
  ideaChannelId: ideaId,
  officerChannelId: officerId,
  projectChannelId: projectId,
};

describe("Discord ID validation", () => {
  it.each([17, 18, 19, 20])(
    "accepts a %i-digit ID",
    (length) => {
      expect(isDiscordId("1".repeat(length))).toBe(true);
    },
  );

  it.each([
    undefined,
    null,
    "",
    123456789012345678,
    "1".repeat(16),
    "1".repeat(21),
    "a".repeat(18),
    ` ${ideaId}`,
    `${ideaId}\n`,
  ])("rejects invalid ID: %j", (value) => {
    expect(isDiscordId(value)).toBe(false);
  });
});

describe("Discord authorization configuration", () => {
  it("accepts valid configuration", () => {
    expect(readDiscordAuthorizationConfig(env))
      .toEqual(config);
  });

  const keys = Object.keys(env) as (keyof typeof env)[];

  it.each(keys)("rejects missing %s", (key) => {
    expect(readDiscordAuthorizationConfig({
      ...env,
      [key]: undefined,
    })).toBeNull();
  });

  it.each(keys)("rejects malformed %s", (key) => {
    expect(readDiscordAuthorizationConfig({
      ...env,
      [key]: "invalid",
    })).toBeNull();
  });

  it.each([
    ["DISCORD_IDEA_CHANNEL_ID", officerId],
    ["DISCORD_IDEA_CHANNEL_ID", projectId],
    ["DISCORD_OFFICER_CHANNEL_ID", projectId],
  ])("rejects duplicate channel: %s", (key, id) => {
    expect(readDiscordAuthorizationConfig({
      ...env,
      [key]: id,
    })).toBeNull();
  });
});

describe("Discord channel permission matrix", () => {
  const operations: DiscordChannelOperation[] = [
    "get_channel",
    "list_messages",
    "send_message",
    "create_thread",
    "add_thread_member",
    "get_message",
    "edit_message",
  ];

  const matrix: Record<DiscordChannelKind, boolean[]> = {
    idea:              [false, true, true, true, false, false, false],
    officer:           [true, true, true, true, false, false, false],
    project:           [true, true, true, true, false, true, true],
    discussion_thread: [true, true, true, false, true, false, false],
    officer_thread:    [true, true, true, false, false, false, false],
    project_thread:    [true, true, true, false, false, false, false],
  };

  const cases = Object.entries(matrix).flatMap(
    ([kind, permissions]) =>
      operations.map((operation, index) => ({
        kind: kind as DiscordChannelKind,
        operation,
        allowed: permissions[index],
      })),
  );

  it.each(cases)(
    "$kind / $operation => $allowed",
    ({ kind, operation, allowed }) => {
      expect(isChannelOperationAllowed(kind, operation))
        .toBe(allowed);
    },
  );
});

describe("Discord channel scope validation", () => {
  const fixedChannels = [
    { id: ideaId, kind: "idea" },
    { id: officerId, kind: "officer" },
    { id: projectId, kind: "project" },
  ];

  it.each(fixedChannels)(
    "recognizes fixed channel: $kind",
    ({ id, kind }) => {
      expect(getFixedChannelKind(id, config)).toBe(kind);

      expect(resolveChannelKind(id, {
        id,
        guild_id: guildId,
        type: 0,
      }, config)).toBe(kind);
    },
  );

  it("does not recognize an unconfigured fixed channel", () => {
    expect(getFixedChannelKind(otherId, config)).toBeNull();
  });

  const fixedChannel = {
    id: ideaId,
    guild_id: guildId,
    type: 0,
  };

  it.each([
    { id: otherId },
    { guild_id: otherId },
    { type: 2 },
    { type: 11 },
    { type: "0" },
  ])("rejects invalid fixed channel: %j", (override) => {
    expect(resolveChannelKind(ideaId, {
      ...fixedChannel,
      ...override,
    }, config)).toBeNull();
  });

  const thread = {
    id: threadId,
    guild_id: guildId,
    parent_id: ideaId,
    owner_id: botId,
    type: 11,
  };

  it.each([
    { parent: ideaId, kind: "discussion_thread" },
    { parent: officerId, kind: "officer_thread" },
    { parent: projectId, kind: "project_thread" },
  ])("recognizes Bot-owned $kind", ({ parent, kind }) => {
    expect(resolveChannelKind(threadId, {
      ...thread,
      parent_id: parent,
    }, config, botId)).toBe(kind);
  });

  it.each([
    { id: otherId },
    { guild_id: otherId },
    { parent_id: otherId },
    { parent_id: null },
    { owner_id: otherId },
    { owner_id: undefined },
    { type: 0 },
    { type: 10 },
    { type: 12 },
  ])("rejects invalid thread: %j", (override) => {
    expect(resolveChannelKind(threadId, {
      ...thread,
      ...override,
    }, config, botId)).toBeNull();
  });

  it.each([undefined, "", "invalid", otherId])(
    "rejects invalid Bot identity: %j",
    (identity) => {
      expect(resolveChannelKind(
        threadId, thread, config, identity,
      )).toBeNull();
    },
  );

  it.each([
    { metadata: null },
    { metadata: undefined },
    { metadata: [] },
    { metadata: [thread] },
    { metadata: "invalid" },
    { metadata: 123 },
    { metadata: {} },
  ])(
    "rejects invalid channel metadata: %j",
    ({ metadata }) => {
      expect(resolveChannelKind(
        threadId, metadata, config, botId,
      )).toBeNull();
    },
  );

  it("rejects an unrelated normal channel", () => {
    expect(resolveChannelKind(otherId, {
      id: otherId,
      guild_id: guildId,
      type: 0,
    }, config, botId)).toBeNull();
  });
});
