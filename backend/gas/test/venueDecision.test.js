const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const crypto = require("node:crypto");

const sid = (n) => String(1580000000000000000n + BigInt(n));

const guildId = sid(1);
const ideaId = sid(2);
const userId = sid(3);
const officerRole = sid(4);
const officerMessageId = sid(5);
const otherId = sid(6);
const officerChannel = sid(7);
const projectChannel = sid(12);
const projectMessage = sid(13);

const sourceDirectory = path.join(__dirname, "../src");

const sources = fs.readdirSync(sourceDirectory)
  .filter(file => file.endsWith(".js"))
  .map(file => ({
    file,
    code: fs.readFileSync(
      path.join(sourceDirectory, file),
      "utf8"
    ),
  }));

function harness(options = {}) {
  const settings = [
    ["key", "value"],
    ["guild_id", guildId],
    ["guide_message_id", sid(8)],
    ["last_idea_message_id", ""],
    ["officer_channel_id", officerChannel],
    ["officer_role_id", officerRole],
    ["project_channel_id", projectChannel],
  ];

  const ideas = [
    [
      "idea_id",
      "author_id",
      "status",
      "created_at",
      "thread_id",
      "initial_notice_id",
      "announcement_message_id",
      "officer_message_id",
      "officer_thread_id",
      "venue_required",
      "venue_decided_by",
      "venue_decided_at",
      "project_message_id",
      "project_thread_id",
    ],
    [
      ideaId,
      userId,
      "OPEN",
      "2026-12-17T12:00:00.000Z",
      ideaId,
      sid(9),
      sid(10),
      officerMessageId,
      officerMessageId,
      "",
      "",
      "",
    ],
  ];

  const properties = {
    SPREADSHEET_ID: "test-sheet",
    INTERNAL_SHARED_SECRET: "test-receiver-secret",
    DISCORD_IDEA_CHANNEL_ID: sid(11),
    DISCORD_WORKER_BASE_URL: "https://worker.example/",
    GAS_TO_WORKER_SECRET: "test-shared-secret",
  };

  const calls = [];
  const writes = [];
  const errors = [];

  let lockAttempts = 0;
  let lockReleases = 0;
  let locked = false;
  let failColumn = options.failColumn || "";
  let publishedMessage = options.existingProjectMessage;
  let projectNotice;
  let threadCreated = false;
  let apiFailed = false;
  let responseLost = false;

  function wrap(rows) {
    function range(start, col, height = 1, width = 1) {
      return {
        getValues() {
          return Array.from({ length: height }, (_, r) =>
            Array.from({ length: width }, (_, c) =>
              rows[start + r - 1]?.[col + c - 1] ?? ""
            )
          );
        },

        setNumberFormat() {
          return this;
        },

        setValues(values) {
          assert.equal(locked, true);

          const column = rows[0][col - 1];

          if (
            rows === ideas &&
            column === failColumn &&
            (
              options.failValue === undefined ||
              values[0][0] === options.failValue
            )
          ) {
            failColumn = "";
            throw new Error("simulated write failure");
          }

          writes.push({
            column,
            values: JSON.parse(JSON.stringify(values)),
          });

          values.forEach((row, r) => {
            row.forEach((value, c) => {
              rows[start + r - 1][col + c - 1] = value;
            });
          });

          return this;
        },

        setValue(value) {
          return this.setValues([[value]]);
        },
      };
    }

    return {
      getLastColumn: () => rows[0].length,
      getLastRow: () => rows.length,
      getMaxRows: () => 100,
      getRange: range,
      getDataRange: () =>
        range(1, 1, rows.length, rows[0].length),
    };
  }

  const context = vm.createContext({
    Math: Object.assign(Object.create(Math), { random: options.random || Math.random }),
    Utilities: {
      Charset: { UTF_8: "utf8" },
      computeHmacSha256Signature(message, secret) {
        return [...crypto.createHmac("sha256", secret)
          .update(message)
          .digest()];
      },
    },

    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput(value) {
        return {
          setMimeType() {
            return JSON.parse(value);
          },
        };
      },
    },

    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => properties[key],
      }),
    },

    SpreadsheetApp: {
      openById(id) {
        assert.equal(id, "test-sheet");

        return {
          getSheetByName(name) {
            if (name === "Ideas") return wrap(ideas);
            if (name === "Settings") return wrap(settings);
            return null;
          },
        };
      },

      flush() {
        options.onFlush?.(ideas, writes);
      },
    },

    LockService: {
      getScriptLock: () => ({
        waitLock(timeout) {
          lockAttempts++;
          assert.equal(timeout, 10000);

          if (options.lockFailure) {
            throw new Error("lock timeout");
          }

          assert.equal(locked, false);
          locked = true;
        },

        releaseLock() {
          assert.equal(locked, true);
          locked = false;
          lockReleases++;
        },
      }),
    },

    UrlFetchApp: {
      fetch(url, request) {
        const payload = JSON.parse(request.payload);

        calls.push({
          url,
          method: request.method,
          authorization: request.headers.Authorization,
          payload,
          locked,
        });

        if (
          !apiFailed &&
          options.failApiPath === payload.path &&
          payload.method === "POST"
        ) {
          apiFailed = true;

          if (options.failWorkerStatus !== undefined) {
            return {
              getResponseCode: () => options.failWorkerStatus,
              getContentText: () => "Service Unavailable",
            };
          }

          return {
            getResponseCode: () => 200,
            getContentText: () => JSON.stringify({
              status: options.failApiStatus ?? 503,
              data: null,
              code: null,
            }),
          };
        }

        if (options.project && !payload.path.includes("/members/")) {
          let data;
          let status = 200;
          let code = null;
          if (payload.path === `/channels/${projectChannel}`) {
            data = { id: projectChannel, guild_id: guildId, type: 0 };
          } else if (payload.path === "/users/@me") {
            data = { id: otherId };
          } else if (payload.path.startsWith(`/channels/${sid(11)}/messages?`)) {
            data = [{
              id: ideaId,
              author: { id: userId },
              content: "体験会を開きたい",
              ...(options.ideaPoll ? {
                poll: {
                  question: { text: "参加したい？" },
                  answers: [
                    { answer_id: 1, poll_media: { text: "はい" } },
                    { answer_id: 2, poll_media: { text: "いいえ" } },
                  ],
                },
              } : {}),
            }];
          } else if (payload.path.startsWith(`/channels/${projectChannel}/messages?`)) {
            data = publishedMessage ? [publishedMessage] : [];
          } else if (payload.path === `/channels/${projectChannel}/messages`) {
            publishedMessage = { id: projectMessage, author: { id: otherId }, ...payload.payload };
            data = publishedMessage;
          } else if (payload.path === `/channels/${ideaId}`) {
            data = { id: ideaId, parent_id: sid(11), name: "体験会を開きたい" };
          } else if (payload.path === `/channels/${projectChannel}/messages/${projectMessage}/threads`) {
            assert.equal(payload.payload.name, "体験会を開きたい");
            if (threadCreated) { status = 400; code = 160004; }
            else { threadCreated = true; data = { id: projectMessage }; }
          } else if (payload.path.startsWith(`/channels/${projectMessage}/messages?`)) {
            data = projectNotice ? [projectNotice] : [];
          } else if (payload.path === `/channels/${projectMessage}/messages`) {
            projectNotice = { id: sid(99), author: { id: otherId }, ...payload.payload };
            data = projectNotice;
          } else if (payload.path === `/channels/${projectMessage}`) {
            data = { id: projectMessage, parent_id: projectChannel };
          } else { throw new Error(`Unexpected request: ${payload.path}`); }
          if (
            !responseLost &&
            options.loseResponsePath === payload.path &&
            payload.method === "POST" &&
            status === 200
          ) {
            responseLost = true;
            throw new Error("simulated lost response after success");
          }

          return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ status, data, code }) };
        }
        const status = options.memberStatus ?? 200;

        return {
          getResponseCode: () => options.workerStatus ?? 200,
          getContentText: () => JSON.stringify({
            status,
            data: status === 200
              ? { roles: options.roles ?? [officerRole] }
              : null,
            code: options.memberCode ?? null,
            ray: "test-ray",
          }),
        };
      },
    },

    console: {
      log() {},
      error(message) {
        errors.push(message);
      },
    },
  });

  for (const { file, code } of sources) {
    vm.runInContext(code, context, { filename: file });
  }

  return {
    ideas,
    settings,
    publish: () => context.publishPendingProjects(),
    calls,
    writes,
    errors,

    lockAttempts: () => lockAttempts,
    lockReleases: () => lockReleases,
    isLocked: () => locked,

    receive(
      overrides = {},
      secret = properties.INTERNAL_SHARED_SECRET,
      timestamp = Date.now()
    ) {
      const payload = JSON.stringify({
        action: "venue_required",
        idea_id: ideaId,
        user_id: userId,
        guild_id: guildId,
        interaction_id: sid(100),
        ...overrides,
      });

      const signature = crypto
        .createHmac("sha256", secret)
        .update(`${timestamp}.${payload}`)
        .digest("hex");

      return context.doPost({
        postData: {
          contents: JSON.stringify({
            timestamp,
            payload,
            signature,
          }),
        },
      });
    },

    run(overrides = {}) {
      return context.recordVenueDecision_({
        action: "venue_required",
        ideaId,
        userId,
        guildId,
        ...overrides,
      });
    },

    decision() {
      return ideas[1].slice(9, 12);
    },
  };
}

function assertReleased(h, count = 1) {
  assert.equal(h.lockReleases(), count);
  assert.equal(h.isLocked(), false);
}

function assertRejected(h, result, code) {
  assert.equal(result.ok, false);
  assert.equal(result.code, code);
  assert.equal(h.writes.length, 0);
}

for (const [action, expected] of [
  ["venue_required", "TRUE"],
  ["venue_not_required", "FALSE"],
]) {
  test(`records ${action}`, () => {
    const h = harness();
    const result = h.run({ action });

    assert.equal(result.ok, true);
    assert.equal(result.code, "OK");
    assert.equal(result.idea_id, ideaId);
    assert.equal(result.venue_required, expected);
    assert.equal(result.venue_decided_by, userId);
    assert.ok(Number.isFinite(Date.parse(result.venue_decided_at)));

    assert.deepEqual(h.decision(), [
      expected,
      userId,
      result.venue_decided_at,
    ]);

    assert.equal(h.ideas[1][2], "VENUE_DECIDED");

    assert.deepEqual(
      h.writes.map(write => write.column),
      ["venue_required", "status"]
    );

    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].url,
      "https://worker.example/internal/discord");
    assert.equal(h.calls[0].method, "post");
    assert.equal(h.calls[0].authorization,
      "Bearer test-shared-secret");
    assert.equal(h.calls[0].payload.method, "GET");
    assert.equal(h.calls[0].payload.path,
      `/guilds/${guildId}/members/${userId}`);
    assert.equal(h.calls[0].locked, true);

    assertReleased(h);
  });
}

test("does not write again for the same decision", () => {
  const h = harness();

  assert.equal(h.run().code, "OK");

  const saved = h.decision();
  const count = h.writes.length;

  assert.equal(h.run().code, "ALREADY_DECIDED");
  assert.deepEqual(h.decision(), saved);
  assert.equal(h.writes.length, count);

  assertReleased(h, 2);
});

test("preserves the first decision against an opposite action", () => {
  const h = harness();

  assert.equal(h.run().code, "OK");

  const saved = h.decision();
  const count = h.writes.length;

  const result = h.run({
    action: "venue_not_required",
    userId: otherId,
  });

  assert.equal(result.code, "ALREADY_DECIDED");
  assert.equal(result.venue_required, "TRUE");
  assert.equal(result.venue_decided_by, userId);
  assert.deepEqual(h.decision(), saved);
  assert.equal(h.writes.length, count);

  assertReleased(h, 2);
});

test("rejects invalid actions and IDs before acquiring a lock", () => {
  const h = harness();

  for (const overrides of [
    { action: "unknown" },
    { ideaId: "" },
    { userId: 123 },
    { guildId: "invalid" },
  ]) {
    assertRejected(h, h.run(overrides), "INVALID_REQUEST");
  }

  assert.equal(h.calls.length, 0);
  assert.equal(h.lockAttempts(), 0);
  assert.equal(h.lockReleases(), 0);
});

test("rejects another guild without calling Discord", () => {
  const h = harness();

  assertRejected(
    h,
    h.run({ guildId: otherId }),
    "FORBIDDEN"
  );

  assert.equal(h.calls.length, 0);
  assertReleased(h);
});

test("rejects a member without the officer role", () => {
  const h = harness({ roles: [otherId] });

  assertRejected(h, h.run(), "FORBIDDEN");
  assert.equal(h.calls.length, 1);
  assertReleased(h);
});

test("rejects a user who is not a guild member", () => {
  const h = harness({
    memberStatus: 404,
    memberCode: 10007,
  });

  assertRejected(h, h.run(), "FORBIDDEN");
  assertReleased(h);
});

test("rejects an unknown idea", () => {
  const h = harness();

  assertRejected(
    h,
    h.run({ ideaId: otherId }),
    "IDEA_NOT_FOUND"
  );

  assertReleased(h);
});

test("rejects missing or mismatched officer thread IDs", () => {
  for (const [messageId, threadId] of [
    ["", ""],
    [officerMessageId, ""],
    [officerMessageId, otherId],
  ]) {
    const h = harness();

    h.ideas[1][7] = messageId;
    h.ideas[1][8] = threadId;

    assertRejected(
      h,
      h.run(),
      "OFFICER_THREAD_NOT_FOUND"
    );

    assertReleased(h);
  }
});

test("fails safely when the officer role is not configured", () => {
  const h = harness();

  h.settings.find(
    ([key]) => key === "officer_role_id"
  )[1] = "";

  assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
  assert.equal(h.calls.length, 0);
  assertReleased(h);
});

test("fails safely when Discord or the Worker is unavailable", () => {
  for (const options of [
    { memberStatus: 403 },
    { memberStatus: 429 },
    { memberStatus: 503 },
    { workerStatus: 503 },
  ]) {
    const h = harness(options);

    assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
    assertReleased(h);
  }
});

test("does not release a lock that was never acquired", () => {
  const h = harness({ lockFailure: true });

  assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
  assert.equal(h.lockAttempts(), 1);
  assert.equal(h.lockReleases(), 0);
  assert.equal(h.calls.length, 0);
});

test("rejects duplicate idea IDs", () => {
  const h = harness();

  h.ideas.push([...h.ideas[1]]);

  assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
  assertReleased(h);
});

test("recovers after a failed decision write", () => {
  const h = harness({ failColumn: "venue_required" });

  assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
  assert.deepEqual(h.decision(), ["", "", ""]);
  assert.equal(h.ideas[1][2], "OPEN");
  assertReleased(h);

  assert.equal(h.run().code, "OK");
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assertReleased(h, 2);
});

test("recovers after a failed status write without overwriting the decision", () => {
  const h = harness({ failColumn: "status" });

  const first = h.run();

  assert.equal(first.code, "VENUE_DECISION_FAILED");
  assert.equal(h.ideas[1][2], "OPEN");
  assert.equal(h.decision()[0], "TRUE");

  const saved = h.decision();

  assertReleased(h);

  const retry = h.run({
    action: "venue_not_required",
    userId: otherId,
  });

  assert.equal(retry.code, "ALREADY_DECIDED");
  assert.deepEqual(h.decision(), saved);
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");

  assert.deepEqual(
    h.writes.map(write => write.column),
    ["venue_required", "status"]
  );

  assertReleased(h, 2);
});

test("rejects inconsistent stored decisions", () => {
  for (const values of [
    ["INVALID", userId, "2026-12-17T12:00:00.000Z"],
    ["TRUE", "", "2026-12-17T12:00:00.000Z"],
    ["TRUE", userId, "invalid-date"],
    ["", userId, ""],
  ]) {
    const h = harness();

    h.ideas[1].splice(9, 3, ...values);

    assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
    assertReleased(h);
  }
});

test("detects a decision changed after writing", () => {
  const h = harness({
    onFlush(ideas, writes) {
      if (writes.length === 1) {
        ideas[1][9] = "FALSE";
      }
    },
  });

  assert.equal(h.run().code, "VENUE_DECISION_FAILED");
  assert.equal(h.ideas[1][2], "OPEN");
  assertReleased(h);
});

test("preserves PROJECT_CREATED status", () => {
  const h = harness();

  h.ideas[1][2] = "PROJECT_CREATED";
  h.ideas[1].splice(
    9, 3,
    "TRUE",
    userId,
    "2026-12-17T12:00:00.000Z"
  );

  const saved = h.decision();

  assert.equal(h.run().code, "ALREADY_DECIDED");
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");
  assert.deepEqual(h.decision(), saved);
  assert.equal(h.writes.length, 0);
  assertReleased(h);
});

test("normalizes whitespace around stored idea IDs", () => {
  const h = harness();

  h.ideas[1][0] = ` ${ideaId} `;

  assert.equal(h.run().code, "OK");
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assertReleased(h);
});

test("rejects an invalid idea status", () => {
  const h = harness();

  h.ideas[1][2] = "INVALID";

  assertRejected(h, h.run(), "VENUE_DECISION_FAILED");
  assertReleased(h);
});


test("routes a signed venue_required request to the decision handler", () => {
  const h = harness();
  const result = h.receive();

  assert.equal(result.success, true);
  assert.equal(result.code, "OK");
  assert.equal(result.idea_id, ideaId);
  assert.equal(result.venue_required, "TRUE");
  assert.equal(result.venue_decided_by, userId);
  assert.equal(result.venue_decided_at, h.decision()[2]);
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assert.equal(result.thread_url, undefined);
  assertReleased(h, 2);
});

test("routes a signed venue_not_required request", () => {
  const h = harness();

  const result = h.receive({
    action: "venue_not_required",
  });

  assert.equal(result.success, true);
  assert.equal(result.code, "OK");
  assert.equal(result.venue_required, "FALSE");
  assert.equal(h.decision()[0], "FALSE");
  assertReleased(h, 2);
});

test("preserves ALREADY_DECIDED in the receiver response", () => {
  const h = harness();

  assert.equal(h.receive().code, "OK");

  const saved = h.decision();
  const writeCount = h.writes.length;

  const result = h.receive({
    action: "venue_not_required",
    user_id: otherId,
    interaction_id: sid(101),
  });

  assert.equal(result.success, true);
  assert.equal(result.code, "ALREADY_DECIDED");
  assert.equal(result.venue_required, "TRUE");
  assert.deepEqual(h.decision(), saved);
  assert.equal(h.writes.length, writeCount);
  assertReleased(h, 4);
});

test("preserves authorization failures in the receiver response", () => {
  const h = harness({ roles: [] });

  const result = h.receive();

  assert.equal(result.success, false);
  assert.equal(result.code, "FORBIDDEN");
  assert.equal(result.venue_required, undefined);
  assert.equal(h.writes.length, 0);
  assertReleased(h);
});

test("rejects invalid signatures before processing venue decisions", () => {
  const h = harness();

  const result = h.receive({}, "wrong-secret");

  assert.equal(result.success, false);
  assert.equal(result.code, "INVALID_SIGNATURE");
  assert.equal(h.lockAttempts(), 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.writes.length, 0);
});

test("rejects expired venue decision requests", () => {
  const h = harness();

  const result = h.receive(
    {},
    "test-receiver-secret",
    Date.now() - 300001
  );

  assert.equal(result.success, false);
  assert.equal(result.code, "EXPIRED_REQUEST");
  assert.equal(h.lockAttempts(), 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.writes.length, 0);
});

test("rejects invalid IDs before processing venue decisions", () => {
  const h = harness();

  for (const field of [
    "idea_id",
    "user_id",
    "guild_id",
    "interaction_id",
  ]) {
    const result = h.receive({ [field]: "invalid" });

    assert.equal(result.success, false);
    assert.equal(result.code, "INVALID_ID");
  }

  assert.equal(h.lockAttempts(), 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.writes.length, 0);
});

test("preserves decision failures in the receiver response", () => {
  const h = harness({ memberStatus: 503 });

  const result = h.receive();

  assert.equal(result.success, false);
  assert.equal(result.code, "VENUE_DECISION_FAILED");
  assert.equal(h.writes.length, 0);
  assertReleased(h);
});

for (const [action, expected] of [["venue_required", "会場：調整中"], ["venue_not_required", "会場を借りない"]]) {
  test(`publishes one project for ${action}`, () => {
    const h = harness({ project: true });
    assert.equal(h.receive({ action }).success, true);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.deepEqual(h.ideas[1].slice(12, 14), [projectMessage, projectMessage]);
    assert.equal(h.receive({ action }).success, true);
    const posts = h.calls.filter(call => call.payload.path === `/channels/${projectChannel}/messages`);
    assert.equal(posts.length, 1);
    assert.match(posts[0].payload.payload.content, new RegExp(expected));
    assert.deepEqual(posts[0].payload.payload.message_reference, { type: 1, message_id: ideaId, channel_id: sid(11) });
    assert.equal(h.publish(), 0);
  });
}

function projectPosts(h) {
  return h.calls.filter(call =>
    call.payload.path === `/channels/${projectChannel}/messages` &&
    call.payload.method === "POST"
  );
}

function projectSourceLink(id = ideaId) {
  return `https://discord.com/channels/${guildId}/${sid(11)}/${id}`;
}

function existingProject(overrides = {}) {
  return {
    id: projectMessage,
    author: { id: otherId },
    content: [
      "## 企画下書き",
      `[🔗 元のアイデアを見る](${projectSourceLink()})`,
    ].join("\n"),
    ...overrides,
  };
}

test("forwards normal project ideas with safe mentions", () => {
  const h = harness({ project: true });

  assert.equal(h.receive().success, true);
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");

  const posts = projectPosts(h);
  assert.equal(posts.length, 1);

  const payload = posts[0].payload.payload;

  assert.deepEqual(payload.message_reference, {
    type: 1,
    message_id: ideaId,
    channel_id: sid(11),
  });
  assert.ok(payload.content.includes(
    "ついに、みんなの「やりたい！」が企画になったぞ！！！",
  ));
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
});

test("publishes poll ideas without forwarding", () => {
  const h = harness({
    project: true,
    ideaPoll: true,
  });

  assert.equal(h.receive().success, true);
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");

  const posts = projectPosts(h);
  assert.equal(posts.length, 1);

  const payload = posts[0].payload.payload;

  assert.equal(payload.message_reference, undefined);
  assert.ok(payload.content.includes("体験会を開きたい"));
  assert.ok(payload.content.endsWith(
    `[🔗 元のアイデアを見る](${projectSourceLink()})`,
  ));
  assert.ok(!payload.content.includes(
    "元のアイデアを転送しました。",
  ));
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
});

for (const [format, overrides] of [
  ["forward", {
    content: "## 企画下書き\n元のアイデアを転送しました。",
    message_reference: {
      type: 1,
      message_id: ideaId,
      channel_id: sid(11),
    },
  }],
  ["current link", {}],
  ["legacy link", {
    content: `## 企画下書き\n元の投稿 <${projectSourceLink()}>`,
  }],
]) {
  test(`recovers a project with ${format} without reposting`, () => {
    const h = harness({
      project: true,
      existingProjectMessage: existingProject(overrides),
    });

    assert.equal(h.receive().success, true);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.deepEqual(h.ideas[1].slice(12, 14), [
      projectMessage,
      projectMessage,
    ]);
    assert.equal(projectPosts(h).length, 0);
    assert.equal(h.publish(), 0);
  });
}

for (const [reason, reference] of [
  ["wrong message", {
    type: 1,
    message_id: sid(99),
    channel_id: sid(11),
  }],
  ["wrong channel", {
    type: 1,
    message_id: ideaId,
    channel_id: projectChannel,
  }],
  ["wrong type", {
    type: 0,
    message_id: ideaId,
    channel_id: sid(11),
  }],
]) {
  test(`rejects project recovery with ${reason} despite a valid link`, () => {
    const h = harness({
      project: true,
      existingProjectMessage: existingProject({
        id: sid(98),
        message_reference: reference,
      }),
    });

    assert.equal(h.receive().success, true);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.equal(projectPosts(h).length, 1);
    assert.equal(h.ideas[1][12], projectMessage);
  });
}

for (const [reason, overrides] of [
  ["another idea", {
    content: [
      "## 企画下書き",
      `[🔗 元のアイデアを見る](${projectSourceLink(sid(99))})`,
    ].join("\n"),
  }],
  ["another author", {
    author: { id: userId },
  }],
]) {
  test(`does not recover a project belonging to ${reason}`, () => {
    const h = harness({
      project: true,
      existingProjectMessage: existingProject({
        id: sid(98),
        ...overrides,
      }),
    });

    assert.equal(h.receive().success, true);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.equal(projectPosts(h).length, 1);
    assert.equal(h.ideas[1][12], projectMessage);
  });
}

for (const failColumn of ["project_message_id", "project_thread_id"]) {
  test(`resumes publication after failed ${failColumn} save`, () => {
    const h = harness({ project: true, failColumn });
    assert.equal(h.receive().success, true);
    assert.equal(h.ideas[1][2], "VENUE_DECIDED");
    assert.equal(h.publish(), 1);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.equal(h.calls.filter(call => call.payload.path === `/channels/${projectChannel}/messages`).length, 1);
  });
}

test("recovers after a failed project status write", () => {
  const h = harness({
    project: true,
    failColumn: "status",
    failValue: "PROJECT_CREATED",
  });

  const first = h.receive();

  assert.equal(first.success, true);
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");

  const decision = h.decision();
  const ids = h.ideas[1].slice(12, 14);

  assert.deepEqual(ids, [projectMessage, projectMessage]);
  assertReleased(h, 2);

  assert.equal(h.publish(), 1);
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");

  assert.deepEqual(h.decision(), decision);
  assert.deepEqual(h.ideas[1].slice(12, 14), ids);

  const posts = h.calls.filter(call =>
    call.payload.path === `/channels/${projectChannel}/messages`
  );

  const threads = h.calls.filter(call =>
    call.payload.path ===
      `/channels/${projectChannel}/messages/${projectMessage}/threads`
  );

  assert.equal(posts.length, 1);
  assert.equal(threads.length, 1);
  assertReleased(h, 3);
});

test("recovers after a failed project message API request", () => {
  const h = harness({
    project: true,
    failApiPath: `/channels/${projectChannel}/messages`,
    failApiStatus: 503,
  });

  const first = h.receive();

  assert.equal(first.success, true);
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assert.equal(h.ideas[1][12] ?? "", "");
  assert.equal(h.ideas[1][13] ?? "", "");

  const decision = h.decision();

  assertReleased(h, 2);

  assert.equal(h.publish(), 1);
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");
  assert.deepEqual(h.decision(), decision);
  assert.deepEqual(
    h.ideas[1].slice(12, 14),
    [projectMessage, projectMessage]
  );

  const posts = h.calls.filter(call =>
    call.payload.path === `/channels/${projectChannel}/messages`
  );

  const threads = h.calls.filter(call =>
    call.payload.path ===
      `/channels/${projectChannel}/messages/${projectMessage}/threads`
  );

  assert.equal(posts.length, 2);
  assert.equal(threads.length, 1);
  assertReleased(h, 3);

  assert.equal(h.publish(), 0);
  assertReleased(h, 4);
});

test("recovers after a failed project thread API request", () => {
  const threadPath =
    `/channels/${projectChannel}/messages/${projectMessage}/threads`;

  const h = harness({
    project: true,
    failApiPath: threadPath,
    failApiStatus: 503,
  });

  const first = h.receive();

  assert.equal(first.success, true);
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assert.equal(h.ideas[1][12], projectMessage);
  assert.equal(h.ideas[1][13] ?? "", "");

  const decision = h.decision();

  assertReleased(h, 2);

  assert.equal(h.publish(), 1);
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");
  assert.deepEqual(h.decision(), decision);
  assert.deepEqual(
    h.ideas[1].slice(12, 14),
    [projectMessage, projectMessage]
  );

  const posts = h.calls.filter(call =>
    call.payload.path === `/channels/${projectChannel}/messages`
  );

  const threads = h.calls.filter(call =>
    call.payload.path === threadPath
  );

  assert.equal(posts.length, 1);
  assert.equal(threads.length, 2);
  assertReleased(h, 3);

  assert.equal(h.publish(), 0);
  assertReleased(h, 4);
});

for (const stage of ["message", "thread"]) {
  test(`recovers from project rate limit at ${stage}`, () => {
    const messagePath = `/channels/${projectChannel}/messages`;
    const threadPath =
      `${messagePath}/${projectMessage}/threads`;

    const h = harness({
      project: true,
      failApiPath: stage === "message" ? messagePath : threadPath,
      failApiStatus: 429,
    });

    const first = h.receive();

    assert.equal(first.success, true);
    assert.equal(h.ideas[1][2], "VENUE_DECIDED");
    assert.equal(
      h.ideas[1][12] ?? "",
      stage === "message" ? "" : projectMessage
    );
    assert.equal(h.ideas[1][13] ?? "", "");

    const decision = h.decision();

    assertReleased(h, 2);

    assert.equal(h.publish(), 1);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.deepEqual(h.decision(), decision);
    assert.deepEqual(
      h.ideas[1].slice(12, 14),
      [projectMessage, projectMessage]
    );

    const posts = h.calls.filter(call =>
      call.payload.path === messagePath
    );

    const threads = h.calls.filter(call =>
      call.payload.path === threadPath
    );

    assert.equal(posts.length, stage === "message" ? 2 : 1);
    assert.equal(threads.length, stage === "thread" ? 2 : 1);

    assertReleased(h, 3);
    assert.equal(h.publish(), 0);
    assertReleased(h, 4);
  });
}

for (const stage of ["message", "thread"]) {
  test(`recovers from Worker failure at project ${stage}`, () => {
    const messagePath = `/channels/${projectChannel}/messages`;
    const threadPath =
      `${messagePath}/${projectMessage}/threads`;

    const h = harness({
      project: true,
      failApiPath: stage === "message" ? messagePath : threadPath,
      failWorkerStatus: 503,
    });

    const first = h.receive();

    assert.equal(first.success, true);
    assert.equal(h.ideas[1][2], "VENUE_DECIDED");
    assert.equal(
      h.ideas[1][12] ?? "",
      stage === "message" ? "" : projectMessage
    );
    assert.equal(h.ideas[1][13] ?? "", "");

    const decision = h.decision();

    assertReleased(h, 2);

    assert.equal(h.publish(), 1);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");
    assert.deepEqual(h.decision(), decision);
    assert.deepEqual(
      h.ideas[1].slice(12, 14),
      [projectMessage, projectMessage]
    );

    const posts = h.calls.filter(call =>
      call.payload.path === messagePath
    );

    const threads = h.calls.filter(call =>
      call.payload.path === threadPath
    );

    assert.equal(posts.length, stage === "message" ? 2 : 1);
    assert.equal(threads.length, stage === "thread" ? 2 : 1);

    assertReleased(h, 3);
    assert.equal(h.publish(), 0);
    assertReleased(h, 4);
  });
}

for (const stage of ["message", "thread"]) {
  test(`recovers from lost project response at ${stage}`, () => {
    const messagePath = `/channels/${projectChannel}/messages`;
    const threadPath =
      `${messagePath}/${projectMessage}/threads`;

    const h = harness({
      project: true,
      loseResponsePath:
        stage === "message" ? messagePath : threadPath,
    });

    const first = h.receive();

    assert.equal(first.success, true);
    assert.equal(h.ideas[1][2], "VENUE_DECIDED");
    assert.equal(
      h.ideas[1][12] ?? "",
      stage === "message" ? "" : projectMessage
    );
    assert.equal(h.ideas[1][13] ?? "", "");

    const decision = h.decision();
    assertReleased(h, 2);

    assert.equal(h.publish(), 1);
    assert.equal(h.ideas[1][2], "PROJECT_CREATED");

    assert.deepEqual(h.decision(), decision);
    assert.deepEqual(
      h.ideas[1].slice(12, 14),
      [projectMessage, projectMessage]
    );

    const posts = h.calls.filter(call =>
      call.payload.path === messagePath
    );

    const threads = h.calls.filter(call =>
      call.payload.path === threadPath
    );

    assert.equal(posts.length, 1);
    assert.equal(threads.length, stage === "thread" ? 2 : 1);

    if (stage === "thread") {
      assert.ok(h.calls.some(call =>
        call.payload.method === "GET" &&
        call.payload.path === `/channels/${projectMessage}`
      ));
    }

    assertReleased(h, 3);
    assert.equal(h.publish(), 0);
    assertReleased(h, 4);
  });
}

test("recovers publication through a repeated venue interaction", () => {
  const messagePath = `/channels/${projectChannel}/messages`;
  const threadPath =
    `${messagePath}/${projectMessage}/threads`;

  const h = harness({
    project: true,
    loseResponsePath: messagePath,
  });

  const first = h.receive();

  assert.equal(first.success, true);
  assert.equal(first.code, "OK");
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assert.match(first.message, /企画公開は未完了/);

  const decision = h.decision();

  assert.equal(decision[0], "TRUE");
  assert.equal(decision[1], userId);
  assertReleased(h, 2);

  const retry = h.receive({
    action: "venue_not_required",
    user_id: otherId,
    interaction_id: sid(101),
  });

  assert.equal(retry.success, true);
  assert.equal(retry.code, "ALREADY_DECIDED");
  assert.equal(retry.venue_required, "TRUE");
  assert.equal(retry.venue_decided_by, userId);
  assert.doesNotMatch(retry.message, /企画公開は未完了/);

  assert.equal(h.ideas[1][2], "PROJECT_CREATED");
  assert.deepEqual(h.decision(), decision);
  assert.deepEqual(
    h.ideas[1].slice(12, 14),
    [projectMessage, projectMessage]
  );

  assert.equal(h.calls.filter(call =>
    call.payload.path === messagePath
  ).length, 1);

  assert.equal(h.calls.filter(call =>
    call.payload.path === threadPath
  ).length, 1);

  assertReleased(h, 4);
});

test("selects project copy independently and publishes one thread notice", () => {
  const values = [0, 0.99, 0.4, 0.25, 0.99];
  const h = harness({ project: true, random: () => values.shift() });
  assert.equal(h.receive().success, true);
  const post = h.calls.find(call => call.payload.path === `/channels/${projectChannel}/messages`);
  const notice = h.calls.find(call => call.payload.path === `/channels/${projectMessage}/messages`);
  assert.ok(post.payload.payload.content.startsWith("# 🎉 KITHUB、新企画始動！！！"));
  assert.ok(post.payload.payload.content.includes("ここから伝説を作っていこうぜ！！！"));
  assert.ok(post.payload.payload.content.includes("-# ここまで来た君たち、なかなかやるじゃん。"));
  assert.ok(notice.payload.payload.content.includes("さあ、俺たちの本気を見せてやろうぜ！！！"));
  assert.ok(notice.payload.payload.content.includes("-# この企画を見届けるまで、BOTは眠れません。"));
  assert.equal(notice.payload.payload.nonce, `n${projectMessage}`);
  assert.equal(values.length, 0);
  assert.equal(h.publish(), 0);
});

test("recovers a lost project notice response without duplicate posts", () => {
  const noticePath = `/channels/${projectMessage}/messages`;
  const h = harness({ project: true, loseResponsePath: noticePath });
  assert.equal(h.receive().success, true);
  assert.equal(h.ideas[1][2], "VENUE_DECIDED");
  assert.deepEqual(h.ideas[1].slice(12, 14), [projectMessage, projectMessage]);
  assert.equal(h.publish(), 1);
  assert.equal(h.ideas[1][2], "PROJECT_CREATED");
  assert.equal(h.calls.filter(call => call.payload.path === noticePath && call.payload.method === "POST").length, 1);
});
