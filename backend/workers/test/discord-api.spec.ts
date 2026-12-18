import { createExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const IncomingRequest =
  Request<unknown, IncomingRequestCfProperties>;

const guildId = "1582692748551651350";
const ideaId = "1582692748551651351";
const officerId = "1582692748551651352";
const projectId = "1582692748551651353";
const messageId = "1582692748551651354";
const userId = "1582692748551651355";
const otherId = "1582692748551651356";

const secret = "a".repeat(64);

const env = {
  DISCORD_PUBLIC_KEY: "",
  DISCORD_BOT_TOKEN: "test-bot-token",
  GAS_TO_WORKER_SECRET: secret,
  DISCORD_GUILD_ID: guildId,
  DISCORD_IDEA_CHANNEL_ID: ideaId,
  DISCORD_OFFICER_CHANNEL_ID: officerId,
  DISCORD_PROJECT_CHANNEL_ID: projectId,
};

const api = "https://discord.com/api/v10";
const channelPath = `/channels/${ideaId}`;

const routes = [
  "/internal/discord/idea-messages",
  "/internal/discord/health",
] as const;

const [messagesRoute, healthRoute] = routes;

const metadata = {
  id: ideaId,
  guild_id: guildId,
  type: 0,
};

const message = {
  id: messageId,
  author: {
    id: userId,
    bot: false,
    system: false,
    username: "test-user",
  },
  content: "Test idea",
  type: 0,
  webhook_id: null,
  timestamp: "2026-12-18T00:00:00.000Z",
  extra_field: "not forwarded",
};

function send(
  path: string,
  options: {
    method?: string;
    authorization?: string | null;
    bindings?: typeof env;
  } = {},
) {
  const headers = new Headers();

  const authorization =
    options.authorization === undefined
      ? `Bearer ${secret}`
      : options.authorization;

  if (authorization !== null) {
    headers.set("Authorization", authorization);
  }

  return worker.fetch(
    new IncomingRequest(
      `https://worker.example${path}`,
      {
        method: options.method ?? "GET",
        headers,
      },
    ),
    options.bindings ?? env,
    createExecutionContext(),
  );
}

function mockDiscord(responses: Response[] = []) {
  const upstream = vi.fn<typeof fetch>();

  for (const response of responses) {
    upstream.mockResolvedValueOnce(response);
  }

  vi.stubGlobal("fetch", upstream);
  return upstream;
}

function expectMetadataOnly(
  upstream: ReturnType<typeof mockDiscord>,
) {
  expect(upstream).toHaveBeenCalledTimes(1);

  const [url, options] = upstream.mock.calls[0];

  expect(url).toBe(`${api}${channelPath}`);
  expect(options?.method).toBe("GET");
  expect(options?.body).toBeUndefined();
}

function expectHistoryRequest(
  upstream: ReturnType<typeof mockDiscord>,
  query: string,
) {
  expect(upstream).toHaveBeenCalledTimes(2);

  expect(upstream.mock.calls[0][0])
    .toBe(`${api}${channelPath}`);

  const [url, options] = upstream.mock.calls[1];

  expect(url).toBe(
    `${api}${channelPath}/messages?${query}`,
  );

  expect(options?.method).toBe("GET");
  expect(options?.body).toBeUndefined();
  expect(options?.redirect).toBe("manual");
  expect(options?.cache).toBe("no-store");

  expect(new Headers(options?.headers)
    .get("Authorization"))
    .toBe("Bot test-bot-token");
}

afterEach(() => vi.unstubAllGlobals());

describe("Dedicated Discord route success", () => {
  it("returns only the expected message fields", async () => {
    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json([message]),
    ]);

    const result = await send(messagesRoute);

    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control"))
      .toBe("no-store");

    expect(await result.json()).toEqual([{
      id: messageId,
      author: {
        id: userId,
        bot: false,
        system: false,
      },
      content: "Test idea",
      type: 0,
      webhook_id: null,
      timestamp: message.timestamp,
    }]);

    expectHistoryRequest(upstream, "limit=100");
  });

  it("preserves pagination parameters", async () => {
    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json([]),
    ]);

    const result = await send(
      `${messagesRoute}?limit=50&before=${messageId}`,
    );

    expect(result.status).toBe(200);
    expect(await result.json()).toEqual([]);

    expectHistoryRequest(
      upstream,
      `limit=50&before=${messageId}`,
    );
  });

  it("returns the health response contract", async () => {
    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json([message]),
    ]);

    const result = await send(healthRoute);

    expect(result.status).toBe(200);

    expect(await result.json()).toEqual({
      success: true,
      discord_status: 200,
      discord_code: null,
      message_count: 1,
    });

    expectHistoryRequest(upstream, "limit=1");
  });

  it("keeps health checks limited to one message", async () => {
    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json([]),
    ]);

    const result = await send(
      `${healthRoute}?limit=100&before=${messageId}`,
    );

    expect(result.status).toBe(200);

    expect(await result.json()).toEqual({
      success: true,
      discord_status: 200,
      discord_code: null,
      message_count: 0,
    });

    expectHistoryRequest(upstream, "limit=1");
  });
});

describe.each(routes)("Dedicated route security: %s", (route) => {
  it.each([
    null,
    `Bearer ${"b".repeat(64)}`,
    "Bearer invalid",
  ])("rejects invalid authentication", async (authorization) => {
    const upstream = mockDiscord();

    const result = await send(route, { authorization });

    expect(result.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  const invalidBindings = [
    { DISCORD_GUILD_ID: "" },
    { DISCORD_IDEA_CHANNEL_ID: "" },
    { DISCORD_OFFICER_CHANNEL_ID: "" },
    { DISCORD_PROJECT_CHANNEL_ID: "" },
    { DISCORD_IDEA_CHANNEL_ID: "invalid" },
    { DISCORD_PROJECT_CHANNEL_ID: officerId },
    { GAS_TO_WORKER_SECRET: "invalid" },
    { DISCORD_BOT_TOKEN: "" },
  ];

  it.each(invalidBindings)(
    "fails closed with invalid configuration: %j",
    async (override) => {
      const upstream = mockDiscord();

      const result = await send(route, {
        bindings: { ...env, ...override },
      });

      expect(result.status).toBe(500);
      expect(upstream).not.toHaveBeenCalled();
    },
  );

  it("rejects POST requests", async () => {
    const upstream = mockDiscord();

    const result = await send(route, {
      method: "POST",
    });

    expect(result.status).toBe(405);
    expect(result.headers.get("Allow")).toBe("GET");
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    { id: otherId },
    { guild_id: otherId },
    { type: 2 },
  ])("rejects unauthorized channel metadata: %j",
    async (override) => {
      const upstream = mockDiscord([
        Response.json({ ...metadata, ...override }),
      ]);

      const result = await send(route);

      expect(result.status).toBe(403);

      expect(await result.json()).toEqual({
        success: false,
        error: "forbidden_channel",
      });

      expectMetadataOnly(upstream);
    },
  );

  it.each([403, 404, 503])(
    "stops when metadata lookup returns %i",
    async (status) => {
      const upstream = mockDiscord([
        Response.json({ code: 10003 }, { status }),
      ]);

      const result = await send(route);

      expect(result.status).toBe(502);

      expect(await result.json()).toEqual({
        success: false,
        discord_status: status,
        discord_code: 10003,
        message_count: null,
      });

      expectMetadataOnly(upstream);
    },
  );

  it("rejects unexpected successful metadata status", async () => {
    const upstream = mockDiscord([
      Response.json(metadata, { status: 201 }),
    ]);

    const result = await send(route);

    expect(result.status).toBe(502);
    expectMetadataOnly(upstream);
  });

  it("preserves Discord history error details", async () => {
    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json({ code: 50001 }, { status: 403 }),
    ]);

    const result = await send(route);

    expect(result.status).toBe(502);

    expect(await result.json()).toEqual({
      success: false,
      discord_status: 403,
      discord_code: 50001,
      message_count: null,
    });

    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("rejects a non-array history response", async () => {
    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json({ unexpected: true }),
    ]);

    const result = await send(route);

    expect(result.status).toBe(502);

    expect(await result.json()).toEqual({
      success: false,
      discord_status: 200,
      discord_code: null,
      message_count: null,
    });

    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("stops on metadata network failure", async () => {
    const upstream = mockDiscord();

    upstream.mockRejectedValueOnce(
      new Error("Network unavailable"),
    );

    const result = await send(route);

    expect(result.status).toBe(502);
    expectMetadataOnly(upstream);
  });
});

describe("Idea message query validation", () => {
  it.each([
    "limit=0",
    "limit=101",
    "limit=-1",
    "limit=1.5",
    "limit=abc",
    "limit=",
    "before=invalid",
    "before=123",
  ])("rejects invalid query: %s", async (query) => {
    const upstream = mockDiscord();

    const result = await send(
      `${messagesRoute}?${query}`,
    );

    expect(result.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
});
