import { createExecutionContext } from "cloudflare:test";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import worker from "../src/index";
import { logDiscordDenial } from "../src/discord-security-log";

const IncomingRequest =
  Request<unknown, IncomingRequestCfProperties>;

const guildId = "1582692748551651350";
const ideaId = "1582692748551651351";
const officerId = "1582692748551651352";
const projectId = "1582692748551651353";
const messageId = "1582692748551651354";
const userId = "1582692748551651355";

const secret = "a".repeat(64);
const invalidSecret = "b".repeat(64);
const token = "TEST_PRIVATE_BOT_TOKEN";
const privateContent = "TEST_PRIVATE_MESSAGE_CONTENT";
const privateError = "TEST_PRIVATE_ERROR_MESSAGE";

const env = {
  DISCORD_PUBLIC_KEY: "",
  DISCORD_BOT_TOKEN: token,
  GAS_TO_WORKER_SECRET: secret,
  DISCORD_GUILD_ID: guildId,
  DISCORD_IDEA_CHANNEL_ID: ideaId,
  DISCORD_OFFICER_CHANNEL_ID: officerId,
  DISCORD_PROJECT_CHANNEL_ID: projectId,
};

const proxyRoute = "/internal/discord";
const messagesRoute = "/internal/discord/idea-messages";
const healthRoute = "/internal/discord/health";

const metadata = {
  id: ideaId,
  guild_id: guildId,
  type: 0,
};

const historyOperation = {
  method: "GET",
  path: `/channels/${ideaId}/messages?limit=100`,
};

function send(
  path: string,
  options: {
    method?: string;
    authorization?: string;
    body?: string;
  } = {},
) {
  return worker.fetch(
    new IncomingRequest(
      `https://worker.example${path}`,
      {
        method: options.method ?? "GET",
        headers: {
          Authorization:
            options.authorization ?? `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        body: options.body,
      },
    ),
    env,
    createExecutionContext(),
  );
}

function sendProxy(
  operation: object,
  authorization = `Bearer ${secret}`,
) {
  return send(proxyRoute, {
    method: "POST",
    authorization,
    body: JSON.stringify(operation),
  });
}

function captureLog() {
  return vi.spyOn(console, "warn")
    .mockImplementation(() => {});
}

function mockDiscord(responses: Response[] = []) {
  const upstream = vi.fn<typeof fetch>();

  for (const response of responses) {
    upstream.mockResolvedValueOnce(response);
  }

  vi.stubGlobal("fetch", upstream);
  return upstream;
}

function expectSafeLog(
  logger: ReturnType<typeof captureLog>,
  expected: Record<string, unknown>,
) {
  expect(logger).toHaveBeenCalledTimes(1);

  const args = logger.mock.calls[0];

  expect(args).toHaveLength(1);
  expect(typeof args[0]).toBe("string");

  const raw = String(args[0]);

  expect(JSON.parse(raw)).toEqual({
    event: "discord_authorization_denied",
    ...expected,
  });

  for (const value of [
    secret,
    invalidSecret,
    token,
    privateContent,
    privateError,
    guildId,
    ideaId,
    officerId,
    projectId,
    messageId,
    userId,
    "Authorization",
    "Bearer ",
    "/channels/",
  ]) {
    expect(raw).not.toContain(value);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Discord security log structure", () => {
  it("LOG-T01: records only the basic allowed fields", () => {
    const logger = captureLog();

    logDiscordDenial(
      "discord_proxy",
      "send_message",
      "invalid_message_payload",
      403,
    );

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "send_message",
      reason: "invalid_message_payload",
      status: 403,
    });
  });

  it("LOG-T02: excludes additional upstream fields", () => {
    const logger = captureLog();

    const upstream = {
      status: 403,
      code: 50001,
      data: {
        token,
        content: privateContent,
        user_id: userId,
      },
      ray: privateError,
    };

    logDiscordDenial(
      "discord_proxy",
      "list_messages",
      "channel_lookup_failed",
      200,
      upstream,
    );

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "list_messages",
      reason: "channel_lookup_failed",
      status: 200,
      discord_status: 403,
      discord_code: 50001,
    });
  });
});

describe("Discord proxy log safety", () => {
  it("LOG-T03: does not expose supplied credentials", async () => {
    const logger = captureLog();
    const upstream = mockDiscord();

    const result = await sendProxy(
      historyOperation,
      `Bearer ${invalidSecret}`,
    );

    expect(result.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "unknown",
      reason: "unauthorized",
      status: 401,
    });
  });

  it("LOG-T04: does not expose invalid JSON", async () => {
    const logger = captureLog();
    const upstream = mockDiscord();

    const result = await send(proxyRoute, {
      method: "POST",
      body: `{"content":"${privateContent}`,
    });

    expect(result.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "unknown",
      reason: "invalid_json",
      status: 400,
    });
  });

  it("LOG-T05: does not expose raw API paths", async () => {
    const logger = captureLog();
    const upstream = mockDiscord();

    const result = await sendProxy({
      method: "GET",
      path: `/channels/${ideaId}/${privateContent}`,
    });

    expect(result.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "unknown",
      reason: "invalid_discord_request",
      status: 400,
    });
  });

  it("LOG-T06: does not expose rejected message content", async () => {
    const logger = captureLog();

    const upstream = mockDiscord([
      Response.json(metadata),
    ]);

    const result = await sendProxy({
      method: "POST",
      path: `/channels/${ideaId}/messages`,
      payload: {
        content: privateContent,
        nonce: `a${messageId}`,
        enforce_nonce: true,
      },
    });

    expect(result.status).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(1);

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "send_message",
      reason: "invalid_message_payload",
      status: 403,
    });
  });

  it("LOG-T07: does not expose Discord error bodies", async () => {
    const logger = captureLog();

    const upstream = mockDiscord([
      Response.json({
        code: 50001,
        message: `${privateError} ${token} ${ideaId}`,
      }, {
        status: 403,
        headers: {
          "cf-ray": privateContent,
        },
      }),
    ]);

    const result = await sendProxy(historyOperation);

    expect(result.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "list_messages",
      reason: "channel_lookup_failed",
      status: 200,
      discord_status: 403,
      discord_code: 50001,
    });
  });

  it("LOG-T08: does not expose thrown error messages", async () => {
    const logger = captureLog();
    const upstream = mockDiscord();

    upstream.mockRejectedValueOnce(
      new Error(`${privateError} ${token} ${secret}`),
    );

    const result = await sendProxy(historyOperation);

    expect(result.status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(1);

    expectSafeLog(logger, {
      route: "discord_proxy",
      operation: "list_messages",
      reason: "discord_request_failed",
      status: 502,
    });
  });
});

describe("Dedicated Discord route log safety", () => {
  it("LOG-T09: safely logs idea-message authorization failures", async () => {
    const logger = captureLog();

    const upstream = mockDiscord([
      Response.json({
        ...metadata,
        guild_id: projectId,
        name: privateContent,
      }),
    ]);

    const result = await send(messagesRoute);

    expect(result.status).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(1);

    expectSafeLog(logger, {
      route: "idea_messages",
      operation: "list_messages",
      reason: "channel_not_allowed",
      status: 403,
    });
  });

  it("LOG-T10: safely logs health authentication failures", async () => {
    const logger = captureLog();
    const upstream = mockDiscord();

    const result = await send(healthRoute, {
      authorization: `Bearer ${invalidSecret}`,
    });

    expect(result.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();

    expectSafeLog(logger, {
      route: "discord_health",
      operation: "list_messages",
      reason: "unauthorized",
      status: 401,
    });
  });

  it("LOG-T11: does not emit denial logs on success", async () => {
    const logger = captureLog();

    const upstream = mockDiscord([
      Response.json(metadata),
      Response.json([]),
    ]);

    const result = await sendProxy(historyOperation);

    expect(result.status).toBe(200);

    expect(await result.json()).toMatchObject({
      status: 200,
      data: [],
    });

    expect(upstream).toHaveBeenCalledTimes(2);
    expect(logger).not.toHaveBeenCalled();
  });
});
