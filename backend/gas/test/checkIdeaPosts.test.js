const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const sid = (n) => String(1580000000000000000n + BigInt(n));
const [guildId, ideaChannel, botId, userId, guide, ideaId, otherId, replyId, noticeId, manualCheckpointId] =
  Array.from({ length: 10 }, (_, i) => sid(i));
const announcementId = sid(11);
const officerChannel = sid(40);
const officerRole = sid(41);
const projectChannel = sid(42);
const officerMessageId = sid(20);
const officerButtonId = sid(21);
const sourceDirectory = path.join(__dirname, "../src");
const sources = fs.readdirSync(sourceDirectory)
  .filter((file) => file.endsWith(".js"))
  .map((file) => ({
    file,
    code: fs.readFileSync(path.join(sourceDirectory, file), "utf8"),
  }));

function harness({
  failColumn = "",
  failCheckpoint = false,
  block = false,
  workerStatus = 200,
  threadError = null,
  threadParentId = ideaChannel,
  ideaContent = "ラズパイ体験会 @everyone <@" + sid(77) + ">",
  reorderOnThreadCreation = false,
  editSettingsOnThreadCreation = () => {},
  storedIdeaId = "",
  officerButtonError = false,
  configFailure = false,
  lockFailure = false,
  releaseFailure = false,
  clock = null,
  random = Math.random,
  ideaPoll = false,
} = {}) {
  const settings = [
    ["key", "value"], ["guild_id", guildId],
    ["guide_message_id", guide], ["last_idea_message_id", ""],
    ["officer_channel_id", officerChannel],
    ["officer_role_id", officerRole],
    ["project_channel_id", projectChannel],
  ];
  const ideas = [["idea_id", "author_id", "status", "created_at", "thread_id", "initial_notice_id", "announcement_message_id", "officer_message_id", "officer_thread_id"]];
  if (storedIdeaId) {
    ideas.push(Array(ideas[0].length).fill(""));
    ideas.push([storedIdeaId, userId, "OPEN", "2026-12-17T12:00:00.000Z", "", "", ""]);
  }
  const message = (id, fields = {}) => ({
    id, timestamp: "2026-12-17T12:00:00.000Z", type: 0, author: { id: userId },
    content: ideaContent,
    ...fields,
  });
  const entries = new Map([
    [ideaChannel, [
      message(replyId, { type: 6 }),
      message(otherId, { author: { id: botId, bot: true } }),
      message(ideaId, ideaPoll ? {
        poll: {
          question: { text: "参加したい？" },
          answers: [
            { answer_id: 1, poll_media: { text: "はい" } },
            { answer_id: 2, poll_media: { text: "いいえ" } },
          ],
        },
      } : {}),
      message(guide),
    ]],
    [ideaId, []],
    [officerChannel, []],
    [officerMessageId, []],
  ]);
  const postCounts = { thread: 0, notice: 0, announcement: 0 };
  const officerCounts = { message: 0, thread: 0, buttons: 0 };
  let madeOfficerThread = false;
  let madeThread = false;
  let lockReleases = 0;
  let lockAttempts = 0;
  const logs = [];
  let ideaSheetReads = 0;
  const ids = {
    SPREADSHEET_ID: "sheet",
    DISCORD_IDEA_CHANNEL_ID: ideaChannel,
    DISCORD_WORKER_BASE_URL: "https://worker.example/",
    GAS_TO_WORKER_SECRET: "test-shared-secret",
  };
  function wrap(rows) {
    function range(start, col, height = 1, width = 1) {
      return {
        getValues: () => Array.from({ length: height }, (_, r) =>
          Array.from({ length: width }, (_, c) => rows[start + r - 1]?.[col + c - 1] ?? ""),
        ),
        setNumberFormat() { return this; },
        setValues(values) {
          for (const [r, valuesRow] of values.entries()) {
            const row = rows[start + r - 1] ?? (rows[start + r - 1] = []);
            for (const [c, value] of valuesRow.entries()) row[col + c - 1] = value;
          }
          return this;
        },
        setValue(value) {
          if (failCheckpoint && rows === settings && rows[start - 1]?.[0] === "last_idea_message_id") {
            failCheckpoint = false;
            throw new Error("simulated checkpoint write failure");
          }
          if (rows === ideas && ideas[0][col - 1] === failColumn) {
            failColumn = "";
            throw new Error("simulated sheet write failure");
          }
          return this.setValues([[value]]);
        },
      };
    }
    return {
      getLastColumn: () => rows[0].length,
      getLastRow: () => rows.length,
      getMaxRows: () => 100,
      getRange: range,
      getDataRange: () => range(1, 1, rows.length, rows[0].length),
    };
  }
  function response(status, body) {
    return {
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({
        status,
        data: status < 300 ? body : null,
        code: body?.code ?? null,
        ray: "test-ray",
      }),
    };
  }
  const context = vm.createContext({
    Math: Object.assign(Object.create(Math), { random }),
    ...(clock ? {
      Date: class extends Date {
        static now() { return clock(); }
      },
    } : {}),
    PropertiesService: {
      getScriptProperties() {
        if (configFailure) {
          throw new Error("simulated config failure");
        }
        return { getProperty: (key) => ids[key] };
      },
    },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (name) => {
      if (name === "Ideas") ideaSheetReads++;
      return wrap(name === "Ideas" ? ideas : settings);
    } }), flush() {} },
    LockService: {
      getScriptLock: () => ({
        waitLock(timeout) {
          lockAttempts++;
          assert.equal(timeout, 10000);
          if (lockFailure) {
            throw new Error("simulated lock timeout");
          }
        },
        releaseLock() {
          lockReleases++;
          if (releaseFailure) {
            throw new Error("simulated release failure");
          }
        },
      }),
    },
    console: {
      log(...args) { logs.push(args); },
    },
    UrlFetchApp: { fetch(url, options) {
      assert.equal(options.followRedirects, false);
      assert.deepEqual({ ...options.headers }, { Authorization: "Bearer test-shared-secret" });
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, "https://worker.example");
      if (options.method === "get") {
        assert.equal(endpoint.pathname, "/internal/discord/idea-messages");
        assert.equal(endpoint.searchParams.get("limit"), "100");
        const readResponse = block
          ? { discord_status: 403, discord_code: 50001 }
          : entries.get(ideaChannel);
        return {
          getResponseCode: () => block ? 502 : 200,
          getContentText: () => JSON.stringify(readResponse),
        };
      }
      assert.equal(endpoint.pathname, "/internal/discord");
      assert.equal(options.method, "post");
      if (workerStatus !== 200) return { getResponseCode: () => workerStatus };
      const { method, path, payload } = JSON.parse(options.payload);
      const pathname = new URL(path, url).pathname;
      if (pathname === "/users/@me") return response(200, { id: botId });
      if (pathname === `/channels/${officerChannel}`) {
        return response(200, {
          id: officerChannel,
          guild_id: guildId,
          type: 0,
        });
      }

      if (pathname === `/channels/${officerMessageId}`) {
        return response(200, {
          id: officerMessageId,
          parent_id: officerChannel,
          guild_id: guildId,
          type: 11,
        });
      }

      if (pathname === `/channels/${ideaId}`) {
        return response(200, { id: ideaId, parent_id: threadParentId });
      }
      if (
        method === "POST" &&
        pathname === `/channels/${officerChannel}/messages/${officerMessageId}/threads`
      ) {
        if (madeOfficerThread) {
          return response(400, { code: 160004 });
        }

        madeOfficerThread = true;
        officerCounts.thread++;

        return response(201, {
          id: officerMessageId,
          parent_id: officerChannel,
        });
      }

      if (method === "POST" && pathname.endsWith("/threads")) {
        assert.equal(pathname, `/channels/${ideaChannel}/messages/${ideaId}/threads`);
        assert.equal(payload.name, ideaContent.trim().split(/\r?\n/, 1)[0].trim().slice(0, 100).trim());
        if (threadError) {
          const { status, code } = threadError;
          threadError = null;
          return response(status, { code });
        }
        if (madeThread) return response(400, { code: 160004 });
        madeThread = true;
        postCounts.thread++;
        if (reorderOnThreadCreation) {
          ideas.splice(1, 0, [otherId, userId, "OPEN", "2026-12-17T12:00:00.000Z", "", "", ""]);
        }
        editSettingsOnThreadCreation(settings);
        return response(201, { id: ideaId });
      }
      const channel = pathname.split("/")[2];
      if (block && channel === ideaChannel) return response(403, { code: 40333 });
      const messages = entries.get(channel);
      if (method === "GET") return response(200, messages);
      const body = payload;

      if (channel === officerChannel) {
        assert.equal(body.enforce_nonce, true);
        assert.equal(body.nonce, `o${ideaId}`);
        assert.deepEqual(body.allowed_mentions, { parse: [] });
        assert.ok(
          body.content.startsWith("# 📣 KITHUB、新企画の予感！！！\n"),
        );

        if (ideaPoll) {
          assert.equal(body.message_reference, undefined);
        } else {
          assert.deepEqual(body.message_reference, {
            type: 1,
            message_id: ideaId,
            channel_id: ideaChannel,
          });
        }
        assert.ok(body.content.length <= 2000);

        officerCounts.message++;

        const sent = message(officerMessageId, {
          author: { id: botId, bot: true },
          ...body,
        });

        messages.unshift(sent);
        return response(200, sent);
      }

      if (channel === officerMessageId) {
        if (officerButtonError) {
          officerButtonError = false;
          return response(503, {});
        }

        assert.equal(body.enforce_nonce, true);
        assert.equal(body.nonce, `v${ideaId}`);
        assert.deepEqual(body.allowed_mentions, { parse: [] });

        const buttons = body.components[0].components;

        assert.equal(buttons[0].custom_id, `venue_required:${ideaId}`);
        assert.equal(buttons[1].custom_id, `venue_not_required:${ideaId}`);

        officerCounts.buttons++;

        const sent = message(officerButtonId, {
          author: { id: botId, bot: true },
          ...body,
        });

        messages.unshift(sent);
        return response(200, sent);
      }

      if (channel === ideaChannel) {
        assert.equal(pathname, `/channels/${ideaChannel}/messages`);
        assert.equal(body.enforce_nonce, true);
        assert.equal(body.message_reference.message_id, ideaId);
        assert.equal(body.message_reference.fail_if_not_exists, true);
        assert.equal(body.nonce, `a${ideaId}`);
        assert.deepEqual(body.allowed_mentions, {
          parse: [],
          replied_user: false,
        });
        assert.equal(
          body.components[0].components[0].custom_id,
          `interest:${ideaId}`,
        );

        postCounts.announcement++;

        const sent = message(announcementId, {
          author: { id: botId, bot: true },
          ...body,
        });

        messages.unshift(sent);
        return response(200, sent);
      }

      assert.equal(pathname, `/channels/${ideaId}/messages`);
      assert.equal(body.enforce_nonce, true);
      assert.ok(!body.content.includes(`<@${sid(77)}>`));
      assert.ok(body.content.length <= 2000);
      assert.deepEqual(body.allowed_mentions, { parse: ["everyone"], users: [userId] });
      assert.match(body.content, new RegExp(`@here <@${userId}>`));
      assert.doesNotMatch(body.content, /@everyone/);
      assert.equal(body.components, undefined);
      postCounts.notice++;
      const sent = message(noticeId, {
        author: { id: botId, bot: true },
        ...body,
      });
      messages.unshift(sent);
      return response(200, sent);
    } },
  });
  for (const { file, code } of sources) {
    vm.runInContext(code, context, { filename: file });
  }
  return {
    run: () => context.checkIdeaPosts(),
    record: () => context.recordIdeaPosts(),
    ideas,
    entries,
    settings,
    checkpoint: () => settings.find(([key]) => key === "last_idea_message_id")[1],
    postCounts,
    officerCounts,
    lockReleases: () => lockReleases,
    lockAttempts: () => lockAttempts,
    logs,
    performanceLogs: () => logs.flatMap(([value]) => {
      if (typeof value !== "string") return [];
      try {
        const parsed = JSON.parse(value);
        return parsed?.event === "idea_poll_performance"
          ? [parsed]
          : [];
      } catch {
        return [];
      }
    }),
    ideaSheetReads: () => ideaSheetReads,
  };
}

test("creates one thread and initial notice for a title-only idea across repeated runs", () => {
  const h = harness({ ideaContent: "ラズパイ体験会" });
  assert.equal(h.run().length, 1);
  assert.deepEqual(h.ideas[1].slice(0, 7), [ideaId, userId, "OPEN", "2026-12-17T12:00:00.000Z", ideaId, noticeId, announcementId]);
  assert.equal(h.entries.get(ideaId)[0].content.includes("ラズパイ体験会"), true);
  assert.equal(h.checkpoint(), replyId);
  assert.equal(h.run().length, 0);
  assert.equal(h.checkpoint(), announcementId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 1 });
});

test("selects the announcement and button independently without duplicate replies", () => {
  const values = [0, 0, 0, 0, 0.99];
  const h = harness({ random: () => values.shift() });
  h.run();
  const reply = h.entries.get(ideaChannel).find(message => message.id === announcementId);
  assert.equal(reply.content, "👀 おっ、なんか面白そうなアイデアが来たぞ！！ちょっとでも気になったら、一緒に話してみよ〜！");
  const button = reply.components[0].components[0];
  assert.equal(button.label, "凸る！！！");
  assert.equal(button.emoji.name, "🏃");
  assert.equal(button.custom_id, `interest:${ideaId}`);
  h.run();
  assert.equal(h.postCounts.announcement, 1);
  assert.equal(values.length, 0);
});

test("chooses independent initial notice variants and quotes all lines", () => {
  const values = [0, 0.99, 0.5, 0, 0];
  const h = harness({ ideaContent: "1行目\n2行目 @everyone", random: () => values.shift() });
  h.run();
  const content = h.entries.get(ideaId)[0].content;
  assert.ok(content.startsWith("# 🫶 なんかwaiwaiしそうだぞーーー！！！\n"));
  assert.ok(content.includes("## 🎉 おもろそうなことは、みんなでやるに限る！！"));
  assert.ok(content.includes("-# とりあえず喋ればなんとかなる説。"));
  assert.ok(content.includes("> 1行目\n> 2行目 @\u200Beveryone"));
  assert.equal(values.length, 0);
});

test("reuses an old-format notice even if its sheet ID is missing", () => {
  const h = harness();
  h.entries.get(ideaId).push({
    id: noticeId,
    author: { id: botId },
    content: `## 議論をはじめよう\n元の投稿 <https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId}>`,
  });
  h.run();
  assert.equal(h.postCounts.notice, 0);
  assert.equal(h.ideas[1][5], noticeId);
});

test("preserves legacy announcement values while completing the initial notice", () => {
  const h = harness({ storedIdeaId: ideaId });
  const legacyAnnouncementId = sid(100);
  h.settings.push(["announcement_channel_id", ideaChannel]);
  h.ideas[2][6] = legacyAnnouncementId;

  assert.equal(h.run().length, 0);
  assert.deepEqual(h.ideas[2].slice(4, 7), [ideaId, noticeId, legacyAnnouncementId]);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 0 });
});

test("fits mention-heavy excerpts in the initial notice while keeping the source link", () => {
  const h = harness({ ideaContent: "@".repeat(900) });
  assert.equal(h.run().length, 1);
  const notice = h.entries.get(ideaId)[0].content;
  assert.ok(notice.includes("…\n"));
  assert.ok(notice.endsWith(`[🔗 元のアイデアを見る](https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId})`));
  assert.equal(h.checkpoint(), replyId);
});

test("finds the idea row again after a sheet reorder during the Discord request", () => {
  const h = harness({ reorderOnThreadCreation: true });
  assert.equal(h.run().length, 1);
  assert.equal(h.ideas[1][0], otherId);
  assert.deepEqual(h.ideas[1].slice(4, 7), ["", "", ""]);
  assert.equal(h.ideas[2][0], ideaId);
  assert.deepEqual(h.ideas[2].slice(4, 7), [ideaId, noticeId, announcementId]);
});

test("writes the checkpoint to its key after the Settings rows are reordered", () => {
  const h = harness({
    editSettingsOnThreadCreation(settings) {
      [settings[1], settings[3]] = [settings[3], settings[1]];
    },
  });
  assert.equal(h.run().length, 1);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.settings[3], ["guild_id", guildId]);
});

test("preserves a checkpoint that was manually updated during the Discord request", () => {
  const h = harness({
    editSettingsOnThreadCreation(settings) {
      settings.find(([key]) => key === "last_idea_message_id")[1] = manualCheckpointId;
    },
  });
  assert.throws(h.run, /last_idea_message_id が変更されました/);
  assert.equal(h.checkpoint(), manualCheckpointId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 1 });
});

test("reuses an idea ID with surrounding whitespace even if its sheet row moves", () => {
  const storedIdeaId = ` ${ideaId} `;
  const h = harness({ storedIdeaId, reorderOnThreadCreation: true });
  assert.equal(h.run().length, 0);
  assert.equal(h.ideas.length, 4);
  const savedIdea = h.ideas.find(([id]) => id === storedIdeaId);
  assert.deepEqual(savedIdea.slice(4, 7), [ideaId, noticeId, announcementId]);
  assert.equal(h.checkpoint(), replyId);
});

for (const column of ["thread_id", "initial_notice_id", "announcement_message_id"]) {
  test(`resumes after a Discord success but failed sheet write of ${column}`, () => {
    const h = harness({ failColumn: column });
    assert.throws(h.run, /simulated sheet write failure/);
    assert.equal(h.checkpoint(), "");
    assert.equal(h.run().length, 0);
    assert.equal(
      h.checkpoint(),
      column === "announcement_message_id" ? announcementId : replyId,
    );
    assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 1 });
  });
}

test("retries a failed thread request without duplicating the Ideas row", () => {
  const h = harness({ threadError: { status: 403, code: 50013 } });
  assert.throws(h.run, /HTTP 403 \(code 50013, cf-ray test-ray\)/);
  assert.equal(h.ideas.length, 2);
  assert.deepEqual(h.ideas[1].slice(4, 7), ["", "", ""]);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 0, notice: 0, announcement: 0 });

  assert.equal(h.run().length, 0);
  assert.equal(h.ideas.length, 2);
  assert.deepEqual(h.ideas[1].slice(4, 7), [ideaId, noticeId, announcementId]);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 1 });
});

test("does not reuse an existing thread from another parent channel", () => {
  const h = harness({ failColumn: "thread_id", threadParentId: otherId });
  assert.throws(h.run, /simulated sheet write failure/);
  assert.throws(h.run, /親チャンネルが一致しません/);
  assert.deepEqual(h.ideas[1].slice(4, 7), ["", "", ""]);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 1, notice: 0, announcement: 0 });
});

test("does not advance the checkpoint when Discord returns an error through the Worker", () => {
  const h = harness({ block: true });
  assert.throws(h.run, /HTTP 403 \(code 40333, cf-ray test-ray\)/);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.ideas.length, 1);
  assert.equal(h.lockReleases(), 1);
});

test("does not advance the checkpoint when the Worker rejects GAS authentication", () => {
  const h = harness({ workerStatus: 401 });
  assert.throws(h.run, /Workerが HTTP 401/);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.ideas.length, 1);
  assert.equal(h.lockReleases(), 1);
});

test("records ideas through the deployed read route and leaves them eligible for discussion setup", () => {
  const h = harness();
  assert.equal(h.record().length, 1);
  assert.deepEqual(h.ideas[1].slice(0, 7), [ideaId, userId, "OPEN", "2026-12-17T12:00:00.000Z", "", "", ""]);
  assert.equal(h.record().length, 0);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 0, notice: 0, announcement: 0 });

  assert.equal(h.run().length, 0);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 1 });
});

test("preserves Discord errors from the deployed read route without writing a row", () => {
  const h = harness({ block: true });
  assert.throws(h.record, /HTTP 403 \(code 50001\)/);
  assert.equal(h.ideas.length, 1);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.lockReleases(), 1);
});


test("skips Ideas sheet when no new messages exist", () => {
  const h = harness();
  h.entries.set(ideaChannel,
    h.entries.get(ideaChannel).filter(m => m.id === guide)
  );

  assert.equal(h.run().length, 0);
  assert.equal(h.ideaSheetReads(), 0);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.lockReleases(), 1);
});

test("skips Ideas sheet for bot and system messages", () => {
  const h = harness();
  h.entries.set(ideaChannel,
    h.entries.get(ideaChannel).filter(m => m.id !== ideaId)
  );

  assert.equal(h.run().length, 0);
  assert.equal(h.ideaSheetReads(), 0);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 0, notice: 0, announcement: 0 });
});

test("reads Ideas only when a new idea exists", () => {
  const h = harness();

  assert.equal(h.run().length, 1);
  assert.equal(h.ideaSheetReads(), 1);

  assert.equal(h.run().length, 0);
  assert.equal(h.ideaSheetReads(), 1);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announcement: 1 });
});

test("recovers from Discord rate limiting without duplication", () => {
  const h = harness({
    threadError: { status: 429, code: null }
  });

  assert.throws(h.run, /HTTP 429/);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.ideas.length, 2);
  assert.equal(h.lockReleases(), 1);
  assert.deepEqual(h.postCounts, {
    thread: 0,
    notice: 0,
    announcement: 0
  });

  assert.equal(h.run().length, 0);
  assert.equal(h.ideas.length, 2);
  assert.equal(h.checkpoint(), replyId);
  assert.equal(h.lockReleases(), 2);
  assert.deepEqual(h.postCounts, {
    thread: 1,
    notice: 1,
    announcement: 1
  });
});

test("preserves checkpoint when Worker is unavailable", () => {
  const h = harness({ workerStatus: 503 });

  assert.throws(h.run, /HTTP 503/);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.ideas.length, 1);
  assert.equal(h.lockReleases(), 1);
});

test("creates exactly one officer message, thread and button post", () => {
  const h = harness({ failCheckpoint: true });

  assert.throws(h.run, /simulated checkpoint write failure/);
  assert.equal(h.checkpoint(), "");

  assert.deepEqual(
    h.ideas[1].slice(7, 9),
    [officerMessageId, officerMessageId],
  );

  assert.deepEqual(h.officerCounts, {
    message: 1,
    thread: 1,
    buttons: 1,
  });

  assert.equal(h.entries.get(officerMessageId)[0].components.length, 1);

  assert.equal(h.run().length, 0);
  assert.equal(h.checkpoint(), announcementId);

  assert.deepEqual(h.officerCounts, {
    message: 1,
    thread: 1,
    buttons: 1,
  });
});

for (const column of ["officer_message_id", "officer_thread_id"]) {
  test(`recovers from a failed write of ${column}`, () => {
    const h = harness({ failColumn: column });

    assert.throws(h.run, /simulated sheet write failure/);
    assert.equal(h.checkpoint(), "");

    assert.equal(h.run().length, 0);

    assert.deepEqual(h.officerCounts, {
      message: 1,
      thread: 1,
      buttons: 1,
    });

    assert.deepEqual(
      h.ideas[1].slice(7, 9),
      [officerMessageId, officerMessageId],
    );
  });
}

test("recovers after an officer button posting failure", () => {
  const h = harness({ officerButtonError: true });

  assert.throws(h.run, /HTTP 503/);
  assert.equal(h.checkpoint(), "");

  assert.deepEqual(h.officerCounts, {
    message: 1,
    thread: 1,
    buttons: 0,
  });

  assert.equal(h.run().length, 0);

  assert.deepEqual(h.officerCounts, {
    message: 1,
    thread: 1,
    buttons: 1,
  });
});

test("rejects missing officer role configuration", () => {
  const h = harness();

  h.settings.find(([key]) => key === "officer_role_id")[1] = "";

  assert.throws(h.run, /officer_role_id/);
  assert.equal(h.checkpoint(), "");

  assert.deepEqual(h.officerCounts, {
    message: 0,
    thread: 0,
    buttons: 0,
  });

  assert.equal(h.ideas.length, 1);
});


test("renders the new officer announcement design", () => {
  const h = harness({ ideaContent: "技術交流会" });

  h.run();

  const posted = h.entries.get(officerChannel)[0];
  const content = posted.content;

  const expected = [
    "# 📣 KITHUB、新企画の予感！！！",
    "",
    "## 💡 【技術交流会】",
    "",
    "## 📋 アイデアの情報",
    "",
    `- 👤 提案者：<@${userId}>`,
    "- 📝 アイデア：技術交流会",
    "- 🚦 ステータス：会場確認なう",
    "",
    "## 🔗 関連リンク",
    "",
    `- [💬 やってみよう！](https://discord.com/channels/${guildId}/${projectChannel})`,
    `- [📨 元のアイデア投稿](https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId})`,
    "",
    "元のアイデアを転送しました。",
    "",
    "## 🚀 アイデアを実現しよう！",
    "",
    "役員のみなさん、開催に向けた確認をお願いします！",
    "",
    "みんなの「やりたい！」を一緒に形にしていこう！！！",
  ].join("\n");

  assert.equal(content, expected);
  assert.deepEqual(posted.allowed_mentions, { parse: [] });
  assert.equal(posted.nonce, `o${ideaId}`);
  assert.equal(posted.enforce_nonce, true);
});

test("renders the new venue question and buttons", () => {
  const h = harness({ ideaContent: "技術交流会" });

  h.run();

  const posted = h.entries.get(officerMessageId)[0];

  assert.equal(posted.content, [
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
  ].join("\n"));

  assert.deepEqual(posted.components, [{
    type: 1,
    components: [
      {
        type: 2,
        style: 3,
        label: "借りる！",
        custom_id: `venue_required:${ideaId}`,
      },
      {
        type: 2,
        style: 2,
        label: "借りない！",
        custom_id: `venue_not_required:${ideaId}`,
      },
    ],
  }]);

  assert.deepEqual(posted.allowed_mentions, { parse: [] });
  assert.equal(posted.nonce, `v${ideaId}`);
  assert.equal(posted.enforce_nonce, true);
});

function officerQuoteContext() {
  const context = vm.createContext({});

  vm.runInContext(
    fs.readFileSync(
      path.join(sourceDirectory, "officerDiscussion.js"),
      "utf8",
    ),
    context,
  );

  return context;
}

test("quotes multiple lines and normalizes line endings", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.equal(
    buildOfficerQuote("A\r\nB\rC\nD\u2028E\u2029F", 100),
    "> A\n> B\n> C\n> D\n> E\n> F",
  );
});

test("preserves a quote that exactly fits its budget", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.equal(buildOfficerQuote("ABC", 5), "> ABC");
});

test("marks a truncated quote with an ellipsis", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.equal(buildOfficerQuote("ABCDE", 5), "> AB…");
});

test("marks truncation at a line boundary", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.equal(buildOfficerQuote("ABC\nDEF", 6), "> ABC…");
  assert.equal(buildOfficerQuote("ABC\nDEF", 7), "> ABC…");
  assert.equal(buildOfficerQuote("ABC\nDEF", 8), "> ABC…");
});

test("does not split a surrogate pair during truncation", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.equal(buildOfficerQuote("A😀BC", 5), "> A…");
});

test("does not leave an incomplete Markdown escape", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.equal(buildOfficerQuote("A*BC", 5), "> A…");
});

test("neutralizes mentions and escapes Markdown in quotes", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  const quote = buildOfficerQuote(
    "@everyone @here <@123> <@&456> **bold**",
    200,
  );

  assert.ok(!quote.includes("@everyone"));
  assert.ok(!quote.includes("@here"));
  assert.ok(!quote.includes("<@123>"));
  assert.ok(!quote.includes("<@&456>"));
  assert.ok(quote.includes("@\u200Beveryone"));
  assert.ok(quote.includes("@\u200Bhere"));
  assert.ok(quote.includes("\\*\\*bold\\*\\*"));
});

test("rejects an insufficient quote budget", () => {
  const { buildOfficerQuote } = officerQuoteContext();

  assert.throws(
    () => buildOfficerQuote("ABC", 2),
    /文字数上限/,
  );
});

test("preserves officer links and footer when truncating long ideas", () => {
  const h = harness({
    ideaPoll: true,
    ideaContent: "技術交流会" + "😀@everyone **本文** ".repeat(90),
  });

  h.run();

  const posted = h.entries.get(officerChannel)[0];
  const content = posted.content;

  assert.ok(content.length <= 2000);
  assert.ok(content.includes("…"));
  assert.ok(!content.includes("@everyone"));

  assert.ok(content.includes(
    `https://discord.com/channels/${guildId}/${projectChannel}`,
  ));

  assert.ok(content.includes(
    `https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId}`,
  ));

  assert.ok(content.endsWith(
    "みんなの「やりたい！」を一緒に形にしていこう！！！",
  ));

  assert.deepEqual(posted.allowed_mentions, { parse: [] });
});

test("keeps officer titles on one line despite unusual line endings", () => {
  const h = harness({
    ideaPoll: true,
    ideaContent: "技術交流会\r追加情報\u2028詳細",
  });

  h.run();

  const content = h.entries.get(officerChannel)[0].content;

  assert.ok(content.includes(
    "## 💡 【技術交流会 追加情報 詳細】\n",
  ));

  assert.ok(content.includes(
    "> 技術交流会\n> 追加情報\n> 詳細",
  ));
});

function legacyOfficerContent(id = ideaId) {
  return [
    "## 開催準備の確認",
    "",
    "技術交流会",
    "",
    `元の投稿 <https://discord.com/channels/${guildId}/${ideaChannel}/${id}>`,
  ].join("\n");
}

test("recovers a legacy officer message without reposting", () => {
  const h = harness({ failColumn: "officer_message_id" });

  assert.throws(h.run, /simulated sheet write failure/);

  const existing = h.entries.get(officerChannel)[0];
  existing.content = legacyOfficerContent();

  assert.equal(h.run().length, 0);

  assert.deepEqual(h.officerCounts, {
    message: 1,
    thread: 1,
    buttons: 1,
  });

  assert.deepEqual(
    h.ideas[1].slice(7, 9),
    [officerMessageId, officerMessageId],
  );

  assert.equal(h.entries.get(officerChannel).length, 1);
  assert.equal(existing.content, legacyOfficerContent());
  assert.equal(h.checkpoint(), announcementId);
});

for (const design of ["legacy", "current"]) {
  test(`does not recover a ${design} officer message for another idea`, () => {
    const h = harness();

    const content = design === "legacy"
      ? legacyOfficerContent(otherId)
      : [
          "# 📣 KITHUB、新企画の予感！！！",
          "",
          `- [📨 元のアイデア投稿](https://discord.com/channels/${guildId}/${ideaChannel}/${otherId})`,
          "",
          "別のアイデア",
        ].join("\n");

    h.entries.get(officerChannel).push({
      id: sid(30),
      type: 0,
      author: { id: botId, bot: true },
      content,
    });

    h.run();

    assert.equal(h.officerCounts.message, 1);
    assert.equal(h.entries.get(officerChannel).length, 2);
    assert.equal(h.ideas[1][7], officerMessageId);
  });

  test(`does not recover a ${design} officer message from a user`, () => {
    const h = harness();

    const content = design === "legacy"
      ? legacyOfficerContent()
      : [
          "# 📣 KITHUB、新企画の予感！！！",
          "",
          `- [📨 元のアイデア投稿](https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId})`,
          "",
          "偽の投稿",
        ].join("\n");

    h.entries.get(officerChannel).push({
      id: sid(30),
      type: 0,
      author: { id: userId },
      content,
    });

    h.run();

    assert.equal(h.officerCounts.message, 1);
    assert.equal(h.entries.get(officerChannel).length, 2);
    assert.equal(h.ideas[1][7], officerMessageId);
  });
}

test("reuses legacy venue buttons during recovery", () => {
  const h = harness({ failCheckpoint: true });

  assert.throws(h.run, /simulated checkpoint write failure/);

  const existing = h.entries.get(officerMessageId)[0];

  existing.content = "会場を借りる必要がありますか？";
  existing.components[0].components[0].label = "会場を借りる";
  existing.components[0].components[1].label = "会場を借りない";

  assert.equal(h.run().length, 0);

  assert.deepEqual(h.officerCounts, {
    message: 1,
    thread: 1,
    buttons: 1,
  });

  assert.equal(h.entries.get(officerMessageId).length, 1);
  assert.equal(existing.content, "会場を借りる必要がありますか？");
  assert.equal(h.checkpoint(), announcementId);
});


test("quotes poll ideas without forwarding", () => {
  const h = harness({
    ideaPoll: true,
    ideaContent: "技術交流会\n参加者募集",
  });

  h.run();

  const posted = h.entries.get(officerChannel)[0];

  assert.equal(posted.message_reference, undefined);
  assert.ok(posted.content.includes(
    "> 技術交流会\n> 参加者募集",
  ));
  assert.ok(!posted.content.includes(
    "元のアイデアを転送しました。",
  ));
  assert.deepEqual(posted.allowed_mentions, { parse: [] });
});

test("forwards normal ideas without duplicating the quote", () => {
  const h = harness({
    ideaContent: "技術交流会\n参加者募集",
  });

  h.run();

  const posted = h.entries.get(officerChannel)[0];

  assert.deepEqual(posted.message_reference, {
    type: 1,
    message_id: ideaId,
    channel_id: ideaChannel,
  });
  assert.ok(posted.content.includes(
    "元のアイデアを転送しました。",
  ));
  assert.ok(!posted.content.includes("> 参加者募集"));
  assert.deepEqual(posted.allowed_mentions, { parse: [] });
});

for (const design of [
  "legacy-forward",
  "legacy-link",
  "current-forward",
  "current-link",
]) {
  test(`recovers ${design} officer messages without duplication`, () => {
    const h = harness({
      failColumn: "officer_message_id",
    });

    assert.throws(h.run, /simulated sheet write failure/);

    const existing = h.entries.get(officerChannel)[0];

    if (design === "legacy-forward") {
      existing.content =
        "## 開催準備の確認\n元のアイデアを転送しました。";
    }

    if (design === "legacy-link") {
      existing.content = [
        "## 開催準備の確認",
        `[🔗 元のアイデアを見る](https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId})`,
      ].join("\n");
    }

    if (design.endsWith("-link")) {
      delete existing.message_reference;
    }

    assert.equal(h.run().length, 0);
    assert.equal(h.officerCounts.message, 1);
    assert.equal(h.entries.get(officerChannel).length, 1);
    assert.equal(h.ideas[1][7], officerMessageId);
  });
}

for (const design of ["legacy", "current"]) {
  for (const [reason, reference] of [
    ["wrong message", {
      type: 1,
      message_id: otherId,
      channel_id: ideaChannel,
    }],
    ["wrong channel", {
      type: 1,
      message_id: ideaId,
      channel_id: projectChannel,
    }],
    ["wrong type", {
      type: 0,
      message_id: ideaId,
      channel_id: ideaChannel,
    }],
  ]) {
    test(`rejects ${design} recovery with ${reason}`, () => {
      const h = harness();

      const content = design === "legacy"
        ? legacyOfficerContent()
        : [
            "# 📣 KITHUB、新企画の予感！！！",
            "",
            `- [📨 元のアイデア投稿](https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId})`,
            "",
            "転送済み投稿",
          ].join("\n");

      h.entries.get(officerChannel).push({
        id: sid(30),
        type: 0,
        author: { id: botId, bot: true },
        content,
        message_reference: reference,
      });

      h.run();

      assert.equal(h.officerCounts.message, 1);
      assert.equal(h.entries.get(officerChannel).length, 2);
      assert.equal(h.ideas[1][7], officerMessageId);
    });
  }
}

// INF-4: Performance instrumentation

function performanceClock() {
  let now = 0;
  return () => {
    now += 10;
    return now;
  };
}

function singlePerformanceLog(h) {
  const logs = h.performanceLogs();
  assert.equal(logs.length, 1);
  return logs[0];
}

test("logs performance when no new messages exist", () => {
  const h = harness({ clock: performanceClock() });
  h.entries.set(ideaChannel, []);

  assert.equal(h.run().length, 0);

  const log = singlePerformanceLog(h);
  assert.equal(log.outcome, "success");
  assert.equal(log.fetched_count, 0);
  assert.equal(log.candidate_count, 0);
  assert.equal(log.saved_count, 0);
  assert.equal(h.ideaSheetReads(), 0);
  assert.equal(h.lockReleases(), 1);
});

test("logs performance when a new idea is processed", () => {
  const h = harness({ clock: performanceClock() });

  assert.equal(h.run().length, 1);

  const log = singlePerformanceLog(h);
  assert.equal(log.outcome, "success");
  assert.equal(log.fetched_count, 3);
  assert.equal(log.candidate_count, 1);
  assert.equal(log.saved_count, 1);
  assert.equal(h.lockReleases(), 1);
});

test("logs configuration failure without acquiring a lock", () => {
  const h = harness({
    configFailure: true,
    clock: performanceClock(),
  });

  assert.throws(() => h.run(), /simulated config failure/);

  const log = singlePerformanceLog(h);
  assert.equal(log.outcome, "failed");
  assert.equal(h.lockAttempts(), 0);
  assert.equal(h.lockReleases(), 0);
  assert.equal("lock_release_ms" in log, false);
});

test("logs lock acquisition failure without releasing a lock", () => {
  const h = harness({
    lockFailure: true,
    clock: performanceClock(),
  });

  assert.throws(() => h.run(), /simulated lock timeout/);

  const log = singlePerformanceLog(h);
  assert.equal(log.outcome, "failed");
  assert.equal(h.lockAttempts(), 1);
  assert.equal(h.lockReleases(), 0);
  assert.equal("lock_release_ms" in log, false);
});

test("logs Discord failure and measures lock release separately", () => {
  const h = harness({
    block: true,
    clock: performanceClock(),
  });

  assert.throws(() => h.run(), /HTTP 403/);

  const log = singlePerformanceLog(h);
  assert.equal(log.outcome, "failed");
  assert.equal(h.lockReleases(), 1);
  assert.equal(log.lock_release_ms, 10);
  assert.equal("fetch_messages_ms" in log, false);
  assert.equal(h.checkpoint(), "");
});

test("logs lock release failure and propagates the error", () => {
  const h = harness({
    releaseFailure: true,
    clock: performanceClock(),
  });
  h.entries.set(ideaChannel, []);

  assert.throws(() => h.run(), /simulated release failure/);

  const log = singlePerformanceLog(h);
  assert.equal(log.outcome, "failed");
  assert.equal(h.lockReleases(), 1);
  assert.equal(log.lock_release_ms, 10);
});

test("measures performance intervals using a controlled clock", () => {
  const h = harness({ clock: performanceClock() });
  h.entries.set(ideaChannel, []);

  h.run();

  const log = singlePerformanceLog(h);
  const phases = [
    "config_ms",
    "lock_wait_ms",
    "spreadsheet_open_ms",
    "settings_read_ms",
    "fetch_messages_ms",
    "process_ideas_ms",
    "checkpoint_ms",
    "lock_release_ms",
  ];

  for (const phase of phases) {
    assert.equal(log[phase], 10, phase);
  }

  assert.equal(log.total_ms, 100);
});

test("excludes sensitive information from performance logs", () => {
  const content = "PRIVATE_TEST_IDEA_CONTENT";
  const h = harness({
    ideaContent: content,
    clock: performanceClock(),
  });

  h.run();

  const log = singlePerformanceLog(h);
  const serialized = JSON.stringify(log);

  for (const sensitive of [
    "test-shared-secret",
    content,
    userId,
    ideaId,
    guildId,
    "https://worker.example",
  ]) {
    assert.equal(serialized.includes(sensitive), false);
  }
});
