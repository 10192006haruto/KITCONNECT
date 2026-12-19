const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const crypto = require("node:crypto");

const sources = ["discordWorker.js", "joinIdeaThread.js", "interactionReceiver.js"].map((file) =>
  [file, fs.readFileSync(path.join(__dirname, "../src", file), "utf8")],
);
const [guildId, ideaId, userId, threadId, otherIdeaId, otherThreadId] = Array.from(
  { length: 6 },
  (_, index) => `10000000000000000${index}`,
);
function createHarness(responses, padStoredIds = false) {
  const properties = {
    DISCORD_WORKER_URL: "https://worker.example",
    WORKER_GAS_SHARED_SECRET: "test-shared-secret",
    SPREADSHEET_ID: "test-spreadsheet",
    INTERNAL_SHARED_SECRET: "receive-secret",
  };
  const sheets = {
    Settings: [
      ["key", "value"],
      ["guild_id", guildId],
    ],
    Ideas: [
      ["idea_id", "thread_id"],
      [ideaId, threadId],
      [otherIdeaId, otherThreadId],
    ],
  };
  const calls = [];
  if (padStoredIds) {
    sheets.Settings[1][1] = ` ${guildId} `;
    sheets.Ideas[1] = [` ${ideaId} `, ` ${threadId} `];
  }
  const errors = [];
  const context = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (key) => properties[key] }),
    },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (name) => ({
          getDataRange: () => ({ getValues: () => sheets[name] }),
        }),
      }),
    },
    UrlFetchApp: {
      fetch(url, options) {
        assert.equal(url, "https://worker.example/internal/discord");
        assert.equal(options.method, "post");
        assert.deepEqual({ ...options.headers }, { Authorization: "Bearer test-shared-secret" });
        const { method, path, payload } = JSON.parse(options.payload);
        assert.equal(payload, undefined);
        calls.push([method, path]);
        const [status, body = {}] = responses.shift();
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({ status, data: null, code: body.code ?? null }),
        };
      },
    },
    console: { error: (message) => errors.push(message) },
    Utilities: { Charset: { UTF_8: "utf8" }, computeHmacSha256Signature: (message, secret) => [...crypto.createHmac("sha256", secret).update(message).digest()] },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (value) => ({ setMimeType: () => JSON.parse(value) }) },
  });
  for (const [filename, source] of sources) {
    vm.runInContext(source, context, { filename });
  }
  return {
    join: (overrides) => context.joinIdeaThread_({ ideaId, userId, guildId, ...overrides }),
    calls,
    errors,
    receive(overrides = {}, secret = properties.INTERNAL_SHARED_SECRET, timestamp = Date.now()) {
      const payload = JSON.stringify({ action: "interest", idea_id: ideaId, user_id: userId, guild_id: guildId, interaction_id: otherIdeaId, ...overrides });
      const signature = crypto.createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
      return context.doPost({ postData: { contents: JSON.stringify({ timestamp, payload, signature }) } });
    },
  };
}

test("accepts a signed button payload and returns its thread link", () => {
  const { receive, calls } = createHarness([[200], [204]]);
  const result = receive();
  assert.equal(result.success, true);
  assert.equal(result.thread_url, `https://discord.com/channels/${guildId}/${threadId}`);
  assert.equal(result.message, `[💬 議論用スレッドに参加する](${result.thread_url})`);
  assert.equal(calls.length, 2);
});

test("rejects incorrect signatures, expired requests and unsupported actions before joining", () => {
  const { receive, calls } = createHarness([]);
  assert.equal(receive({}, "wrong-secret").code, "INVALID_SIGNATURE");
  assert.equal(receive({}, "receive-secret", Date.now() - 300001).code, "EXPIRED_REQUEST");
  assert.equal(receive({ action: "unknown_action" }).code, "UNSUPPORTED_ACTION");
  assert.equal(receive({ user_id: 1 }).code, "INVALID_ID");
  assert.equal(calls.length, 0);
});

test("joins the idea's thread and returns the existing link on repeat", () => {
  const { join, calls } = createHarness([[200], [204], [200], [204]]);
  const first = join();
  assert.equal(first.ok, true);
  assert.equal(first.threadUrl, `https://discord.com/channels/${guildId}/${threadId}`);
  assert.equal(join().threadUrl, first.threadUrl);
  const expected = [
    ["GET", `/guilds/${guildId}/members/${userId}`],
    ["PUT", `/channels/${threadId}/thread-members/${userId}`],
  ];
  assert.deepEqual(calls, [...expected, ...expected]);
});

test("joins the thread associated with the selected idea", () => {
  const { join, calls } = createHarness([[200], [204]]);
  const result = join({ ideaId: otherIdeaId });
  assert.equal(result.threadUrl, `https://discord.com/channels/${guildId}/${otherThreadId}`);
  assert.equal(calls[1][1], `/channels/${otherThreadId}/thread-members/${userId}`);
});

test("normalizes Discord IDs stored with surrounding whitespace", () => {
  const { join, calls } = createHarness([[200], [204]], true);
  assert.equal(join().threadUrl, `https://discord.com/channels/${guildId}/${threadId}`);
  assert.equal(calls[1][1], `/channels/${threadId}/thread-members/${userId}`);
});

test("rejects invalid IDs and another server without calling Discord", () => {
  const { join, calls } = createHarness([]);
  assert.equal(join({ userId: 123 }).code, "INVALID_REQUEST");
  assert.equal(join({ guildId: otherIdeaId }).code, "FORBIDDEN");
  assert.deepEqual(calls, []);
});

test("reports an idea without a registered thread without calling Discord", () => {
  const { join, calls } = createHarness([]);
  assert.equal(join({ ideaId: userId }).code, "THREAD_NOT_FOUND");
  assert.deepEqual(calls, []);
});

test("does not send a thread join request for a non-member", () => {
  const { join, calls } = createHarness([[404, { code: 10007 }]]);
  assert.equal(join().code, "FORBIDDEN");
  assert.equal(calls.length, 1);
});

test("reports missing and archived threads without returning a link", () => {
  for (const [status, discordCode, expectedCode] of [
    [404, 10003, "THREAD_NOT_FOUND"],
    [403, 50083, "THREAD_ARCHIVED"],
  ]) {
    const { join } = createHarness([[200], [status, { code: discordCode }]]);
    const result = join();
    assert.equal(result.code, expectedCode);
    assert.equal(result.threadUrl, undefined);
  }
});

test("returns a safe failure and logs the Discord status and code returned by the Worker", () => {
  const { join, calls, errors } = createHarness([[403, { code: 40333 }]]);
  const result = join();
  assert.equal(result.ok, false);
  assert.equal(result.code, "JOIN_FAILED");
  assert.equal(result.threadUrl, undefined);
  assert.equal(calls.length, 1);
  assert.match(errors[0], /HTTP 403, code 40333/);
  assert.doesNotMatch(errors[0], /test-shared-secret/);
});
