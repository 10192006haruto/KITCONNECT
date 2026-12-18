const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const sid = (n) => String(1580000000000000000n + BigInt(n));
const [guildId, ideaChannel, botId, userId, guide, ideaId, otherId, replyId, noticeId, announceId, announceChannel] =
  Array.from({ length: 11 }, (_, i) => sid(i));
const sourceDirectory = path.join(__dirname, "../src");
const sources = fs.readdirSync(sourceDirectory)
  .filter((file) => file.endsWith(".js"))
  .map((file) => ({
    file,
    code: fs.readFileSync(path.join(sourceDirectory, file), "utf8"),
  }));

function harness({
  failColumn = "",
  block = false,
  workerStatus = 200,
  threadError = null,
  threadParentId = ideaChannel,
  announcementChannelId = announceChannel,
  ideaContent = "ラズパイ体験会 @everyone <@" + sid(77) + ">",
  reorderOnThreadCreation = false,
  editSettingsOnThreadCreation = () => {},
  storedIdeaId = "",
} = {}) {
  const settings = [
    ["key", "value"], ["guild_id", guildId],
    ["guide_message_id", guide], ["last_idea_message_id", ""],
  ];
  if (announcementChannelId) {
    settings.push(["announcement_channel_id", announcementChannelId]);
  }
  const ideas = [["idea_id", "author_id", "status", "created_at", "thread_id", "initial_notice_id", "announcement_message_id"]];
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
      message(ideaId), message(guide),
    ]],
    [ideaId, []],
  ]);
  if (announcementChannelId && announcementChannelId !== ideaChannel) {
    entries.set(announcementChannelId, []);
  }
  const postCounts = { thread: 0, notice: 0, announce: 0 };
  let madeThread = false;
  let lockReleases = 0;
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => ids[key] }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (name) => wrap(name === "Ideas" ? ideas : settings) }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() { lockReleases++; } }) },
    console: { log() {} },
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
      if (pathname === `/channels/${ideaId}`) {
        return response(200, { id: ideaId, parent_id: threadParentId });
      }
      if (method === "POST" && pathname.endsWith("/threads")) {
        assert.equal(pathname, `/channels/${ideaChannel}/messages/${ideaId}/threads`);
        assert.equal(payload.name, ideaContent.slice(0, 100).trim());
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
      assert.ok(channel === announcementChannelId || channel === ideaId);
      const announcement = channel === announcementChannelId;
      const action = announcement ? "announce" : "notice";
      const body = payload;
      assert.equal(body.enforce_nonce, true);
      assert.ok(!body.content.includes(`<@${sid(77)}>`));
      assert.ok(body.content.length <= 2000);
      assert.deepEqual(body.allowed_mentions, announcement ? {parse:["everyone"]} : {parse:["everyone"],users:[userId]});
      if (announcement) {
        assert.match(body.content, /^@everyone /);
        assert.equal(body.content.match(/@everyone/g).length, 1);
        assert.equal(body.components[0].components[0].custom_id, `interest:${ideaId}`);
      } else {
        assert.match(body.content, new RegExp(`@here <@${userId}>`));
        assert.doesNotMatch(body.content, /@everyone/);
      }
      postCounts[action]++;
      const sent = message(announcement ? announceId : noticeId, {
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
    lockReleases: () => lockReleases,
  };
}

test("creates a thread for a title-only idea and announces it in the configured channel", () => {
  const h = harness({ ideaContent: "ラズパイ体験会" });
  assert.equal(h.run().length, 1);
  assert.deepEqual(h.ideas[1], [ideaId, userId, "OPEN", "2026-12-17T12:00:00.000Z", ideaId, noticeId, announceId]);
  assert.equal(h.entries.get(ideaId)[0].content.includes("ラズパイ体験会"), true);
  assert.equal(h.entries.get(announceChannel)[0].content.includes("ラズパイ体験会"), true);
  assert.equal(h.checkpoint(), replyId);
  assert.equal(h.run().length, 0);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
});

test("permits using the idea channel as an explicitly configured announcement channel", () => {
  const h = harness({ announcementChannelId: ideaChannel });
  assert.equal(h.run().length, 1);
  assert.equal(h.entries.get(ideaChannel)[0].id, announceId);
  assert.equal(h.run().length, 0);
  assert.equal(h.checkpoint(), announceId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
});

test("can record ideas but requires an explicit announcement channel before discussion setup", () => {
  const h = harness({ announcementChannelId: null });
  assert.throws(h.run, /Settings の announcement_channel_id/);
  assert.equal(h.ideas.length, 1);
  assert.equal(h.record().length, 1);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 0, notice: 0, announce: 0 });
});

test("fits mention-heavy excerpts in both Discord messages while keeping both links", () => {
  const h = harness({ ideaContent: "@".repeat(900) });
  assert.equal(h.run().length, 1);
  const notice = h.entries.get(ideaId)[0].content;
  const announcement = h.entries.get(announceChannel)[0].content;
  assert.ok(notice.includes("…\n"));
  assert.ok(announcement.includes("…\n"));
  assert.ok(notice.endsWith(`元の投稿 <https://discord.com/channels/${guildId}/${ideaChannel}/${ideaId}>`));
  assert.ok(announcement.endsWith(`議論用スレッド <https://discord.com/channels/${guildId}/${ideaId}>`));
  assert.equal(h.checkpoint(), replyId);
});

test("finds the idea row again after a sheet reorder during the Discord request", () => {
  const h = harness({ reorderOnThreadCreation: true });
  assert.equal(h.run().length, 1);
  assert.equal(h.ideas[1][0], otherId);
  assert.deepEqual(h.ideas[1].slice(4), ["", "", ""]);
  assert.equal(h.ideas[2][0], ideaId);
  assert.deepEqual(h.ideas[2].slice(4), [ideaId, noticeId, announceId]);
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
      settings.find(([key]) => key === "last_idea_message_id")[1] = announceId;
    },
  });
  assert.throws(h.run, /last_idea_message_id が変更されました/);
  assert.equal(h.checkpoint(), announceId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
});

test("reuses an idea ID with surrounding whitespace even if its sheet row moves", () => {
  const storedIdeaId = ` ${ideaId} `;
  const h = harness({ storedIdeaId, reorderOnThreadCreation: true });
  assert.equal(h.run().length, 0);
  assert.equal(h.ideas.length, 4);
  const savedIdea = h.ideas.find(([id]) => id === storedIdeaId);
  assert.deepEqual(savedIdea.slice(4), [ideaId, noticeId, announceId]);
  assert.equal(h.checkpoint(), replyId);
});

test("recognizes the old button ID when completing a failed announcement save", () => {
  const h = harness({ failColumn: "announcement_message_id" });
  assert.throws(h.run, /simulated sheet write failure/);
  h.entries.get(announceChannel)[0].components[0].components[0].custom_id =
    `interested:${ideaId}`;
  assert.equal(h.run().length, 0);
  assert.equal(h.ideas[1][6], announceId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
});

for (const column of ["thread_id", "initial_notice_id", "announcement_message_id"]) {
  test(`resumes after a Discord success but failed sheet write of ${column}`, () => {
    const h = harness({ failColumn: column });
    assert.throws(h.run, /simulated sheet write failure/);
    assert.equal(h.checkpoint(), "");
    assert.equal(h.run().length, 0);
    assert.equal(h.checkpoint(), replyId);
    assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
  });
}

test("retries a failed thread request without duplicating the Ideas row", () => {
  const h = harness({ threadError: { status: 403, code: 50013 } });
  assert.throws(h.run, /HTTP 403 \(code 50013, cf-ray test-ray\)/);
  assert.equal(h.ideas.length, 2);
  assert.deepEqual(h.ideas[1].slice(4), ["", "", ""]);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 0, notice: 0, announce: 0 });

  assert.equal(h.run().length, 0);
  assert.equal(h.ideas.length, 2);
  assert.deepEqual(h.ideas[1].slice(4), [ideaId, noticeId, announceId]);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
});

test("does not reuse an existing thread from another parent channel", () => {
  const h = harness({ failColumn: "thread_id", threadParentId: otherId });
  assert.throws(h.run, /simulated sheet write failure/);
  assert.throws(h.run, /親チャンネルが一致しません/);
  assert.deepEqual(h.ideas[1].slice(4), ["", "", ""]);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 1, notice: 0, announce: 0 });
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
  assert.deepEqual(h.ideas[1], [ideaId, userId, "OPEN", "2026-12-17T12:00:00.000Z", "", "", ""]);
  assert.equal(h.record().length, 0);
  assert.equal(h.checkpoint(), "");
  assert.deepEqual(h.postCounts, { thread: 0, notice: 0, announce: 0 });

  assert.equal(h.run().length, 0);
  assert.equal(h.checkpoint(), replyId);
  assert.deepEqual(h.postCounts, { thread: 1, notice: 1, announce: 1 });
});

test("preserves Discord errors from the deployed read route without writing a row", () => {
  const h = harness({ block: true });
  assert.throws(h.record, /HTTP 403 \(code 50001\)/);
  assert.equal(h.ideas.length, 1);
  assert.equal(h.checkpoint(), "");
  assert.equal(h.lockReleases(), 1);
});
