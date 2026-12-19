import { createExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

const guildId = "1582692748551651350";
const channelId = "1582692748551651358";
const messageId = "1582692748551651359";
const officerId = "1582692748551651360";
const projectId = "1582692748551651361";
const botId = "1582692748551651362";
const userId = "1582692748551651363";
const threadId = messageId;

const env = {
  DISCORD_PUBLIC_KEY: "",
  DISCORD_BOT_TOKEN: "test-bot-token",
  WORKER_GAS_SHARED_SECRET: "test-shared-secret",
  DISCORD_GUILD_ID: guildId,
  DISCORD_IDEA_CHANNEL_ID: channelId,
  DISCORD_OFFICER_CHANNEL_ID: officerId,
  DISCORD_PROJECT_CHANNEL_ID: projectId,
};

const api = "https://discord.com/api/v10";
const channel = `/channels/${channelId}`;
const messages = `${channel}/messages`;
const listMessages = `${messages}?limit=100&before=${messageId}`;
const thread = `/channels/${threadId}`;

const ideaChannel = {
  id: channelId,
  guild_id: guildId,
  type: 0,
};

const officerChannel = {
  id: officerId,
  guild_id: guildId,
  type: 0,
};

const discussionThread = {
  id: threadId,
  guild_id: guildId,
  parent_id: channelId,
  owner_id: botId,
  type: 11,
};

const bot = {
  id: botId,
  bot: true,
};

const announcementPayload = {
  content: "興味がある人は、ぜひ一緒に話しましょう！",
  nonce: `a${messageId}`,
  enforce_nonce: true,
  allowed_mentions: {
    parse: [],
    replied_user: false,
  },
  message_reference: {
    message_id: messageId,
    fail_if_not_exists: true,
  },
  components: [{
    type: 1,
    components: [{
      type: 2,
      style: 1,
      label: "気になる",
      custom_id: `interest:${messageId}`,
    }],
  }],
};

function send(
  operation: object,
  authorization = `Bearer ${env.WORKER_GAS_SHARED_SECRET}`,
  bindings: typeof env & { DISCORD_IDEA_STICKER_IDS?: string; DISCORD_PROJECT_STICKER_IDS?: string; DISCORD_PROJECT_STICKER_ID?: string } = env,
) {
  return worker.fetch(
    new IncomingRequest(
      "https://worker.example/internal/discord",
      {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(operation),
      },
    ),
    bindings,
    createExecutionContext(),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("internal Discord requests", () => {
  it("requires service authentication before contacting Discord", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);

    const result = await send(
      { method: "GET", path: listMessages },
      "Bearer invalid-shared-key",
    );

    expect(result.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    { method: "GET", path: "https://example.com" },
    { method: "GET", path: `${channel}/messages?limit=101` },
    { method: "DELETE", path: `${messages}/${messageId}` },
    { method: "POST", path: messages, payload: [] },
  ])("rejects operations outside the integration contract: $method $path", async (operation) => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);

    const result = await send(operation);

    expect(result.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("fetches a page with the Worker's bot credential and returns the message JSON", async () => {
    const data = [{ id: messageId }];

    const upstream = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(ideaChannel))
      .mockResolvedValueOnce(Response.json(data));

    vi.stubGlobal("fetch", upstream);

    const result = await send({
      method: "GET",
      path: listMessages,
    });

    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      status: 200,
      data,
      code: null,
      ray: null,
    });

    expect(upstream).toHaveBeenCalledTimes(2);
    expect(upstream.mock.calls[0][0]).toBe(`${api}${channel}`);

    const [url, options] = upstream.mock.calls[1];
    const headers = new Headers(options?.headers);

    expect(url).toBe(`${api}${listMessages}`);
    expect(options).toMatchObject({
      method: "GET",
      redirect: "manual",
      cache: "no-store",
    });

    expect(headers.get("Authorization")).toBe("Bot test-bot-token");
    expect(headers.get("User-Agent")).toMatch(/^DiscordBot \(/);
  });

  it.each([
    {
      operation: {
        method: "POST",
        path: `${messages}/${messageId}/threads`,
        payload: { name: "Test idea" },
      },
      lookups: [{ path: channel, data: ideaChannel }],
      data: { id: threadId },
      status: 200,
      reuseLookup: false,
    },
    {
      operation: {
        method: "POST",
        path: messages,
        payload: announcementPayload,
      },
      lookups: [{ path: channel, data: ideaChannel }],
      data: { id: messageId },
      status: 200,
      reuseLookup: false,
    },
    {
      operation: {
        method: "GET",
        path: `/channels/${officerId}`,
      },
      lookups: [{
        path: `/channels/${officerId}`,
        data: officerChannel,
      }],
      data: officerChannel,
      status: 200,
      reuseLookup: true,
    },
    {
      operation: {
        method: "GET",
        path: "/users/@me",
      },
      lookups: [],
      data: bot,
      status: 200,
      reuseLookup: false,
    },
    {
      operation: {
        method: "GET",
        path: `/guilds/${guildId}/members/${userId}`,
      },
      lookups: [],
      data: { user: { id: userId } },
      status: 200,
      reuseLookup: false,
    },
    {
      operation: {
        method: "PUT",
        path: `${thread}/thread-members/${userId}`,
      },
      lookups: [
        { path: thread, data: discussionThread },
        { path: "/users/@me", data: bot },
      ],
      data: null,
      status: 204,
      reuseLookup: false,
    },
  ])("forwards the supported operation $operation.method $operation.path", async ({
    operation,
    lookups,
    data,
    status,
    reuseLookup,
  }) => {
    const upstream = vi.fn<typeof fetch>();

    for (const lookup of lookups) {
      upstream.mockResolvedValueOnce(Response.json(lookup.data));
    }

    if (!reuseLookup) {
      upstream.mockResolvedValueOnce(
        status === 204
          ? new Response(null, { status })
          : Response.json(data, { status }),
      );
    }

    vi.stubGlobal("fetch", upstream);

    const result = await send(operation);

    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      status,
      data,
      code: null,
      ray: null,
    });

    expect(upstream).toHaveBeenCalledTimes(
      lookups.length + (reuseLookup ? 0 : 1),
    );

    lookups.forEach((lookup, index) => {
      const [url, options] = upstream.mock.calls[index];
      expect(url).toBe(`${api}${lookup.path}`);
      expect(options?.method).toBe("GET");
      expect(options?.body).toBeUndefined();
    });

    const [url, options] =
      upstream.mock.calls[upstream.mock.calls.length - 1];

    expect(url).toBe(`${api}${operation.path}`);
    expect(options?.method).toBe(operation.method);
    expect(options?.body).toBe(
      "payload" in operation
        ? JSON.stringify(operation.payload)
        : undefined,
    );
  });

  it("preserves Discord's error code and ray ID for GAS retry and diagnostics", async () => {
    const upstream = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(ideaChannel))
      .mockResolvedValueOnce(Response.json(
        { code: 160004, message: "A thread already exists" },
        {
          status: 400,
          headers: { "cf-ray": "discord-ray" },
        },
      ));

    vi.stubGlobal("fetch", upstream);

    const result = await send({
      method: "POST",
      path: `${messages}/${messageId}/threads`,
      payload: { name: "Test idea" },
    });

    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      status: 400,
      data: null,
      code: 160004,
      ray: "discord-ray",
    });

    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("returns a gateway failure when Discord cannot be reached", async () => {
    const upstream = vi.fn<typeof fetch>()
      .mockRejectedValue(new Error("Network unavailable"));

    vi.stubGlobal("fetch", upstream);

    const result = await send({
      method: "GET",
      path: listMessages,
    });

    expect(result.status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});


describe("Discord proxy authorization", () => {
  const otherId = "1582692748551651364";

  const officerThread = {
    ...discussionThread,
    parent_id: officerId,
  };

  const projectThread = {
    ...discussionThread,
    parent_id: projectId,
  };

  const projectChannel = {
    id: projectId,
    guild_id: guildId,
    type: 0,
  };

  const addMember = {
    method: "PUT",
    path: `${thread}/thread-members/${userId}`,
  };

  const discussionPayload = {
    content: `## 議論をはじめよう\n@here <@${userId}>`,
    nonce: `i${messageId}`,
    enforce_nonce: true,
    allowed_mentions: {
      parse: ["everyone"],
      users: [userId],
    },
  };

  const officerPayload = {
    content: "## 開催準備の確認\nTest",
    nonce: `o${messageId}`,
    enforce_nonce: true,
    allowed_mentions: { parse: [] },
  };

  const projectPayload = {
    content: "## 企画下書き\nTest",
    nonce: `p${messageId}`,
    enforce_nonce: true,
    allowed_mentions: { parse: [] },
  };

  const venuePayload = {
    content: "会場を借りる必要がありますか？",
    nonce: `v${messageId}`,
    enforce_nonce: true,
    allowed_mentions: { parse: [] },
    components: [{
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: "会場を借りる",
          custom_id: `venue_required:${messageId}`,
        },
        {
          type: 2,
          style: 2,
          label: "会場を借りない",
          custom_id: `venue_not_required:${messageId}`,
        },
      ],
    }],
  };

  function mockLookups(data: unknown[]) {
    const upstream = vi.fn<typeof fetch>();

    for (const value of data) {
      upstream.mockResolvedValueOnce(Response.json(value));
    }

    vi.stubGlobal("fetch", upstream);
    return upstream;
  }

  const editableContent = "# 🎉 KITHUB、新企画始動！！！\n\n## 🚦 現在のステータス\n🟡 開催準備中！";
  const editedContent = editableContent.replace("🟡 開催準備中！", "# 🟢 開催決定！！！");
  const editPath = `/channels/${projectId}/messages/${messageId}`;
  const editPayload = { content: editedContent, allowed_mentions: { parse: [] } };
  const editableMessage = { id: messageId, channel_id: projectId, author: bot, content: editableContent };

  it("allows editing a Bot-owned project message linked to its project thread", async () => {
    const upstream = mockLookups([projectChannel, editableMessage, bot, projectThread, { ...editableMessage, content: editedContent }]);
    const result = await send({ method: "PATCH", path: editPath, payload: editPayload });
    expect(result.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(5);
    expect(upstream.mock.calls[4][1]?.method).toBe("PATCH");
    expect(JSON.parse(String(upstream.mock.calls[4][1]?.body))).toEqual(editPayload);
  });

  it.each([
    { existing: { ...editableMessage, author: { id: userId } }, relatedThread: projectThread },
    { existing: editableMessage, relatedThread: discussionThread },
    { existing: { ...editableMessage, content: "unrelated bot message" }, relatedThread: projectThread },
  ])("rejects editing an unrelated or non-Bot project message", async ({ existing, relatedThread }) => {
    const upstream = mockLookups([projectChannel, existing, bot, relatedThread]);
    const result = await send({ method: "PATCH", path: editPath, payload: editPayload });
    expect(result.status).toBe(403);
    expect(upstream.mock.calls.every(call => call[1]?.method === "GET")).toBe(true);
  });

  it("rejects edit payloads with unrestricted mentions or additional fields", async () => {
    for (const payload of [{ ...editPayload, allowed_mentions: { parse: ["everyone"] } }, { ...editPayload, components: [] }]) {
      const upstream = mockLookups([projectChannel]);
      const result = await send({ method: "PATCH", path: editPath, payload });
      expect(result.status).toBe(403);
      expect(upstream).toHaveBeenCalledTimes(1);
    }
  });

  it("allows reading an individual project message only in the project channel", async () => {
    const upstream = mockLookups([projectChannel, editableMessage]);
    expect((await send({ method: "GET", path: editPath })).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
    const blocked = mockLookups([]);
    expect((await send({ method: "GET", path: `${channel}/messages/${messageId}` })).status).toBe(403);
    expect(blocked).not.toHaveBeenCalled();
  });

  it("allows an update command reply in the project thread", async () => {
    const upstream = mockLookups([projectThread, bot, { id: otherId }]);
    const result = await send({ method: "POST", path: `${thread}/messages`, payload: {
      content: "🔨 おおお！！企画が育ってきたぞ！！！\n\n企画情報を更新しました！",
      nonce: `u${otherId}`, enforce_nonce: true,
      allowed_mentions: { parse: [], replied_user: false },
      message_reference: { message_id: otherId, fail_if_not_exists: true },
    } });
    expect(result.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it("allows a single dedicated instruction message in its own project thread", async () => {
    const guide = [
      "# 📝 企画情報を育てよう！！！", "",
      "話し合いで決まったことを、元の企画メッセージに反映できるぞ！", "",
      "## 💡 やり方", "",
      "発案者・役員は、下の入力例をコピーして、変更したい項目だけ残してこのスレッドに投稿してね！", "",
      "```text", "!企画更新", "主催者：ふら", "開催日時：12月22日 17:00", "最低開催人数：3人", "開催形式：対面", "開催内容：ラズパイ体験会", "会場：ACT314", "ステータス：参加者募集中", "```", "",
      "## 🚦 ステータスを変更しよう！", "", "- 🟡 開催準備中", "- 🔵 参加者募集中", "- 🟢 開催決定", "- 🟣 開催終了", "- 🔴 中止", "",
      "コマンドを送ったら、はぶぽむが企画情報を更新するよ！",
      "-# 入力しなかった項目はそのまま。反映されるまで少し待ってね。",
    ].join("\n");
    const payload = { content: guide, nonce: `g${threadId}`, enforce_nonce: true, allowed_mentions: { parse: [] } };
    const upstream = mockLookups([projectThread, bot, { id: otherId }]);
    expect((await send({ method: "POST", path: `${thread}/messages`, payload })).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(3);
    const blocked = mockLookups([projectThread, bot]);
    expect((await send({ method: "POST", path: `${thread}/messages`, payload: { ...payload, nonce: `g${otherId}` } })).status).toBe(403);
    expect(blocked).toHaveBeenCalledTimes(2);
  });

  function expectOnlyLookups(
    upstream: ReturnType<typeof mockLookups>,
    paths: string[],
  ) {
    expect(upstream).toHaveBeenCalledTimes(paths.length);

    paths.forEach((path, index) => {
      const [url, options] = upstream.mock.calls[index];

      expect(url).toBe(`${api}${path}`);
      expect(options?.method).toBe("GET");
      expect(options?.body).toBeUndefined();
    });
  }

  const requiredKeys = [
    "DISCORD_GUILD_ID",
    "DISCORD_IDEA_CHANNEL_ID",
    "DISCORD_OFFICER_CHANNEL_ID",
    "DISCORD_PROJECT_CHANNEL_ID",
  ] as const;

  it.each(requiredKeys)(
    "fails closed when %s is missing",
    async (key) => {
      const upstream = mockLookups([]);

      const result = await send(
        { method: "GET", path: listMessages },
        undefined,
        { ...env, [key]: "" },
      );

      expect(result.status).toBe(503);
      expectOnlyLookups(upstream, []);
    },
  );

  it("rejects duplicate channel configuration", async () => {
    const upstream = mockLookups([]);

    const result = await send(
      { method: "GET", path: listMessages },
      undefined,
      {
        ...env,
        DISCORD_PROJECT_CHANNEL_ID: officerId,
      },
    );

    expect(result.status).toBe(503);
    expectOnlyLookups(upstream, []);
  });

  it.each([
    {
      method: "GET",
      path: `/guilds/${otherId}/members/${userId}`,
    },
    {
      method: "GET",
      path: channel,
    },
    {
      method: "PUT",
      path: `${channel}/thread-members/${userId}`,
    },
  ])("rejects forbidden operation without lookup: $path",
    async (operation) => {
      const upstream = mockLookups([]);

      const result = await send(operation);

      expect(result.status).toBe(403);
      expectOnlyLookups(upstream, []);
    },
  );

  it.each([
    { id: otherId },
    { guild_id: otherId },
    { type: 2 },
  ])("rejects invalid fixed channel metadata: %j",
    async (override) => {
      const upstream = mockLookups([
        { ...ideaChannel, ...override },
      ]);

      const result = await send({
        method: "POST",
        path: messages,
        payload: announcementPayload,
      });

      expect(result.status).toBe(403);
      expectOnlyLookups(upstream, [channel]);
    },
  );

  it.each([
    { parent_id: otherId },
    { guild_id: otherId },
    { type: 0 },
  ])("rejects out-of-scope thread: %j",
    async (override) => {
      const upstream = mockLookups([
        { ...discussionThread, ...override },
      ]);

      const result = await send(addMember);

      expect(result.status).toBe(403);
      expectOnlyLookups(upstream, [thread]);
    },
  );

  it("rejects a thread owned by another user", async () => {
    const upstream = mockLookups([
      { ...discussionThread, owner_id: otherId },
      bot,
    ]);

    const result = await send(addMember);

    expect(result.status).toBe(403);
    expectOnlyLookups(upstream, [thread, "/users/@me"]);
  });

  it("rejects member addition to officer threads", async () => {
    const upstream = mockLookups([officerThread, bot]);

    const result = await send(addMember);

    expect(result.status).toBe(403);
    expectOnlyLookups(upstream, [thread, "/users/@me"]);
  });

  it("rejects project drafts posted to project threads", async () => {
    const upstream = mockLookups([projectThread, bot]);

    const result = await send({
      method: "POST",
      path: `${thread}/messages`,
      payload: projectPayload,
    });

    expect(result.status).toBe(403);
    expectOnlyLookups(upstream, [thread, "/users/@me"]);
  });

  it("rejects an invalid announcement", async () => {
    const upstream = mockLookups([ideaChannel]);

    const result = await send({
      method: "POST",
      path: messages,
      payload: {
        ...announcementPayload,
        embeds: [],
      },
    });

    expect(result.status).toBe(403);
    expectOnlyLookups(upstream, [channel]);
  });

  it("rejects an invalid thread creation payload", async () => {
    const upstream = mockLookups([ideaChannel]);

    const result = await send({
      method: "POST",
      path: `${messages}/${messageId}/threads`,
      payload: { name: "Test", type: 12 },
    });

    expect(result.status).toBe(403);
    expectOnlyLookups(upstream, [channel]);
  });

  it("rejects an unauthorized mention", async () => {
    const upstream = mockLookups([discussionThread, bot]);

    const result = await send({
      method: "POST",
      path: `${thread}/messages`,
      payload: {
        ...discussionPayload,
        content: `${discussionPayload.content} @everyone`,
      },
    });

    expect(result.status).toBe(403);
    expectOnlyLookups(upstream, [thread, "/users/@me"]);
  });

  it.each([403, 404, 503])(
    "stops when channel lookup returns %i",
    async (status) => {
      const upstream = mockLookups([]);

      upstream.mockResolvedValueOnce(
        Response.json({ code: 10003 }, { status }),
      );

      const result = await send({
        method: "POST",
        path: messages,
        payload: announcementPayload,
      });

      expect(result.status).toBe(200);

      expect(await result.json()).toMatchObject({
        status,
        code: 10003,
        data: null,
      });

      expectOnlyLookups(upstream, [channel]);
    },
  );

  it.each([201, 204, 302])(
    "does not treat metadata status %i as operation success",
    async (status) => {
      const upstream = mockLookups([]);

      upstream.mockResolvedValueOnce(
        status === 201
          ? Response.json(ideaChannel, { status })
          : new Response(null, { status }),
      );

      const result = await send({
        method: "POST",
        path: messages,
        payload: announcementPayload,
      });

      expect(result.status).toBe(502);
      expectOnlyLookups(upstream, [channel]);
    },
  );

  it("rejects invalid Bot metadata", async () => {
    const upstream = mockLookups([
      discussionThread,
      { id: botId, bot: false },
    ]);

    const result = await send(addMember);

    expect(result.status).toBe(502);
    expectOnlyLookups(upstream, [thread, "/users/@me"]);
  });

  it.each([
    {
      name: "discussion notice",
      target: thread,
      lookups: [discussionThread, bot],
      lookupPaths: [thread, "/users/@me"],
      payload: discussionPayload,
    },
    {
      name: "officer notice",
      target: `/channels/${officerId}`,
      lookups: [officerChannel],
      lookupPaths: [`/channels/${officerId}`],
      payload: officerPayload,
    },
    {
      name: "venue buttons",
      target: thread,
      lookups: [officerThread, bot],
      lookupPaths: [thread, "/users/@me"],
      payload: venuePayload,
    },
    {
      name: "project draft",
      target: `/channels/${projectId}`,
      lookups: [projectChannel],
      lookupPaths: [`/channels/${projectId}`],
      payload: projectPayload,
    },
  ])("forwards valid $name", async ({
    target, lookups, lookupPaths, payload,
  }) => {
    const upstream = mockLookups(lookups);

    upstream.mockResolvedValueOnce(
      Response.json({ id: messageId }),
    );

    const result = await send({
      method: "POST",
      path: `${target}/messages`,
      payload,
    });

    expect(result.status).toBe(200);

    expect(await result.json()).toMatchObject({
      status: 200,
      data: { id: messageId },
    });

    expect(upstream).toHaveBeenCalledTimes(
      lookupPaths.length + 1,
    );

    lookupPaths.forEach((path, index) => {
      const [url, options] = upstream.mock.calls[index];
      expect(url).toBe(`${api}${path}`);
      expect(options?.method).toBe("GET");
      expect(options?.body).toBeUndefined();
    });

    const [url, options] =
      upstream.mock.calls[lookupPaths.length];

    expect(url).toBe(`${api}${target}/messages`);
    expect(options?.method).toBe("POST");
    expect(options?.body).toBe(JSON.stringify(payload));
  });

  const ideaStickerIds = [
    "1582692748551651381",
    "1582692748551651382",
    "1582692748551651383",
  ];
  const projectStickerId = "1582692748551651384";
  const rocketStickerId = "1582692748551651385";
  const stickerEnv = {
    ...env,
    DISCORD_IDEA_STICKER_IDS: ideaStickerIds.join(","),
    DISCORD_PROJECT_STICKER_IDS: [projectStickerId, rocketStickerId].join(","),
  };

  it.each([0, 1, 2])("selects configured idea celebration sticker %d", async (index) => {
    const random = vi.spyOn(Math, "random").mockReturnValue((index + 0.5) / 3);
    try {
      const upstream = mockLookups([ideaChannel, { id: messageId }]);
      const response = await send({
        method: "POST", path: messages, payload: announcementPayload,
      }, undefined, stickerEnv);
      expect(await response.json()).toMatchObject({ status: 200 });
      expect(JSON.parse(String(upstream.mock.calls[1][1]?.body))).toEqual({
        ...announcementPayload, sticker_ids: [ideaStickerIds[index]],
      });
      expect(upstream).toHaveBeenCalledTimes(2);
    } finally {
      random.mockRestore();
    }
  });

  it.each([projectStickerId, rocketStickerId])(
    "adds the selected project celebration sticker %s including forwards",
    async (stickerId) => {
      const random = vi.spyOn(Math, "random").mockReturnValue(
        stickerId === projectStickerId ? 0.25 : 0.75,
      );
      try {
        const payload = {
          ...projectPayload,
          message_reference: { type: 1, message_id: messageId, channel_id: channelId },
        };
        const upstream = mockLookups([projectChannel, { id: messageId }]);
        const response = await send({
          method: "POST", path: `/channels/${projectId}/messages`, payload,
        }, undefined, stickerEnv);
        expect(await response.json()).toMatchObject({ status: 200 });
        expect(JSON.parse(String(upstream.mock.calls[1][1]?.body))).toEqual({
          ...payload, sticker_ids: [stickerId],
        });
        expect(upstream).toHaveBeenCalledTimes(2);
      } finally {
        random.mockRestore();
      }
    },
  );

  it("supports the earlier single project sticker variable", async () => {
    const upstream = mockLookups([projectChannel, { id: messageId }]);
    const response = await send({
      method: "POST", path: `/channels/${projectId}/messages`, payload: projectPayload,
    }, undefined, { ...env, DISCORD_PROJECT_STICKER_ID: projectStickerId });
    expect(await response.json()).toMatchObject({ status: 200 });
    expect(JSON.parse(String(upstream.mock.calls[1][1]?.body))).toEqual({
      ...projectPayload, sticker_ids: [projectStickerId],
    });
  });

  it("keeps officer posts free of celebration stickers", async () => {
    const upstream = mockLookups([officerChannel, { id: messageId }]);
    const response = await send({
      method: "POST", path: `/channels/${officerId}/messages`, payload: officerPayload,
    }, undefined, stickerEnv);
    expect(await response.json()).toMatchObject({ status: 200 });
    expect(JSON.parse(String(upstream.mock.calls[1][1]?.body))).toEqual(officerPayload);
  });

  it("does not allow a caller to inject an arbitrary sticker", async () => {
    const upstream = mockLookups([ideaChannel]);
    const response = await send({
      method: "POST", path: messages,
      payload: { ...announcementPayload, sticker_ids: [projectStickerId] },
    }, undefined, stickerEnv);
    expect(response.status).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("retries the original message after a definite sticker rejection", async () => {
    const upstream = mockLookups([ideaChannel]);
    upstream.mockResolvedValueOnce(Response.json({ code: 10060 }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ id: messageId }));
    const response = await send({
      method: "POST", path: messages, payload: announcementPayload,
    }, undefined, stickerEnv);
    expect(await response.json()).toMatchObject({ status: 200 });
    expect(JSON.parse(String(upstream.mock.calls[2][1]?.body))).toEqual(announcementPayload);
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it("does not retry a potentially uncertain upstream failure", async () => {
    const upstream = mockLookups([ideaChannel]);
    upstream.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    const response = await send({
      method: "POST", path: messages, payload: announcementPayload,
    }, undefined, stickerEnv);
    expect(await response.json()).toMatchObject({ status: 503 });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  describe("Officer UI migration through proxy", () => {
    const currentOfficer = {
      ...officerPayload,
      content: [
        "# 📣 KITHUB、新企画の予感！！！",
        "",
        "## 💡 【技術交流会】",
        "",
        `- 👤 提案者：<@${userId}>`,
        `- [💬 やってみよう！](https://discord.com/channels/${guildId}/${projectId})`,
        `- [📨 元のアイデア投稿](https://discord.com/channels/${guildId}/${channelId}/${messageId})`,
        "",
        "> 技術交流会",
      ].join("\n"),
    };

    const currentVenue = {
      ...venuePayload,
      content: [
        "# 🏫 会場はどうする？",
        "",
        "企画を実現するための第一歩！",
        "",
        "今回の企画では、会場を借りる必要はある？",
        "",
        "- 🏫 会場を借りる：会場の確保・調整が必要な企画",
        "- 🌐 会場を借りない：会場の確保・調整が不要な企画",
        "",
        "ボタンを押して、次のステップに進もう！",
      ].join("\n"),
      components: [{
        type: 1,
        components: [
          {
            ...venuePayload.components[0].components[0],
            label: "借りる！",
          },
          {
            ...venuePayload.components[0].components[1],
            label: "借りない！",
          },
        ],
      }],
    };

    const officerTarget = `/channels/${officerId}`;

    it.each([
      {
        name: "current officer notice",
        target: officerTarget,
        lookups: [officerChannel],
        lookupPaths: [officerTarget],
        payload: currentOfficer,
      },
      {
        name: "current venue buttons",
        target: thread,
        lookups: [officerThread, bot],
        lookupPaths: [thread, "/users/@me"],
        payload: currentVenue,
      },
    ])("forwards valid $name", async ({
      target, lookups, lookupPaths, payload,
    }) => {
      const upstream = mockLookups(lookups);

      upstream.mockResolvedValueOnce(
        Response.json({ id: messageId }),
      );

      const result = await send({
        method: "POST",
        path: `${target}/messages`,
        payload,
      });

      expect(result.status).toBe(200);

      expect(await result.json()).toMatchObject({
        status: 200,
        data: { id: messageId },
      });

      expect(upstream).toHaveBeenCalledTimes(
        lookupPaths.length + 1,
      );

      lookupPaths.forEach((path, index) => {
        const [url, options] = upstream.mock.calls[index];

        expect(url).toBe(`${api}${path}`);
        expect(options?.method).toBe("GET");
        expect(options?.body).toBeUndefined();
      });

      const [url, options] =
        upstream.mock.calls[lookupPaths.length];

      expect(url).toBe(`${api}${target}/messages`);
      expect(options?.method).toBe("POST");
      expect(options?.body).toBe(JSON.stringify(payload));
    });

    it.each([
      {
        name: "unexpected heading",
        payload: {
          ...currentOfficer,
          content: "unexpected",
        },
      },
      {
        name: "unauthorized mentions",
        payload: {
          ...currentOfficer,
          allowed_mentions: { parse: ["everyone"] },
        },
      },
      {
        name: "extra payload fields",
        payload: {
          ...currentOfficer,
          embeds: [],
        },
      },
    ])("blocks officer $name before POST", async ({ payload }) => {
      const upstream = mockLookups([officerChannel]);

      const result = await send({
        method: "POST",
        path: `${officerTarget}/messages`,
        payload,
      });

      expect(result.status).toBeGreaterThanOrEqual(400);
      expect(result.status).toBeLessThan(500);

      expectOnlyLookups(upstream, [officerTarget]);
    });

    it.each([
      {
        name: "legacy content with current buttons",
        payload: {
          ...venuePayload,
          components: currentVenue.components,
        },
      },
      {
        name: "current content with legacy buttons",
        payload: {
          ...currentVenue,
          components: venuePayload.components,
        },
      },
      {
        name: "modified content",
        payload: {
          ...currentVenue,
          content: currentVenue.content + "!",
        },
      },
      {
        name: "unauthorized mentions",
        payload: {
          ...currentVenue,
          allowed_mentions: { parse: ["everyone"] },
        },
      },
      {
        name: "incorrect button ID",
        payload: {
          ...currentVenue,
          components: [{
            type: 1,
            components: [
              {
                ...currentVenue.components[0].components[0],
                custom_id: `venue_required:${otherId}`,
              },
              currentVenue.components[0].components[1],
            ],
          }],
        },
      },
      {
        name: "incorrect button style",
        payload: {
          ...currentVenue,
          components: [{
            type: 1,
            components: [
              {
                ...currentVenue.components[0].components[0],
                style: 4,
              },
              currentVenue.components[0].components[1],
            ],
          }],
        },
      },
    ])("blocks venue $name before POST", async ({ payload }) => {
      const upstream = mockLookups([officerThread, bot]);

      const result = await send({
        method: "POST",
        path: `${thread}/messages`,
        payload,
      });

      expect(result.status).toBeGreaterThanOrEqual(400);
      expect(result.status).toBeLessThan(500);

      expectOnlyLookups(upstream, [thread, "/users/@me"]);
    });
  });

  it("allows recovery of an existing discussion thread",
    async () => {
      const upstream = mockLookups([discussionThread, bot]);

      const result = await send({
        method: "GET",
        path: thread,
      });

      expect(result.status).toBe(200);

      expect(await result.json()).toMatchObject({
        status: 200,
        data: discussionThread,
      });

      expectOnlyLookups(upstream, [thread, "/users/@me"]);
    },
  );
});
