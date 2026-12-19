const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const sid = n => String(1580000000000000000n + BigInt(n));
const [guildId, channelId, threadId, authorId, officerId, otherId, officerRoleId, botId] = Array.from({length: 8}, (_, index) => sid(index + 1));
const original = [
  "# 🎉 KITHUB、新企画始動！！！", "", "## 💡 テスト企画", "",
  "## 🚦 現在のステータス", "", "🟡 開催準備中！", "", "まだまだみんなのアイデアを募集中！！！", "",
  "## 📋 企画の情報", "", "- 👑 主催者：相談中", "- 📅 開催日時：相談中",
  "- 👥 最低開催人数：相談中", "- 🌐 開催形式：相談中", "- 📝 開催内容：相談中", "- 🏫 会場：調整中", "",
  "## 🚀 さあ、実現に向けて動き出そう！！！", "", "waiwai！", "", "元のアイデア：", "> アイデア本文", "", "## 🔗 [元のアイデアを見る](https://discord.com/channels/123/456/789)",
].join("\n");

function makeHarness(options = {}) {
  const properties = new Map();
  let projectContent = options.content || original;
  let patchCount = 0;
  let failPatch = Boolean(options.failPatch);
  let failedReply = Boolean(options.failReply);
  const replies = [];
  const messages = (options.commands || []).map(([id, user, content]) => ({ id: sid(id), type: 0, author: { id: user }, content }));
  const context = vm.createContext({
    console: { log() {}, error() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value) }) },
    SpreadsheetApp: { openById: () => ({}) },
  });
  for (const filename of fs.readdirSync(path.join(__dirname, "../src")).filter(name => name.endsWith(".js"))) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../src", filename), "utf8"), context);
  }
  Object.assign(context, {
    readDiscordWorkerConfig: () => ({}),
    readIdeaCheckProperty: () => "test",
    openIdeaCheckSettings: () => ({}),
    readIdeaCheckSettings: () => ({ guildId, projectChannelId: channelId, officerRoleId }),
    getIdeaCheckTable: () => ({ columns: { author_id: 0, status: 1, project_message_id: 2, project_thread_id: 3 }, sheet: { getDataRange: () => ({ getValues: () => [["author_id", "status", "project_message_id", "project_thread_id"], [authorId, "PROJECT_CREATED", threadId, threadId]] }) } }),
    fetchIdeaCheckBotId: () => botId,
    fetchNewIdeaCheckMessages: (id, after) => {
      assert.equal(id, threadId);
      return [...messages, ...replies].filter(message => message.id > after).sort((a, b) => a.id.localeCompare(b.id));
    },
    fetchIdeaCheckData: (requestPath, worker, payload) => {
      if (payload) {
        assert.equal(requestPath, `/channels/${threadId}/messages`);
        const reply = { ...payload, id: sid(100 + replies.length), author: { id: botId, bot: true } };
        replies.push(reply);
        if (failedReply) { failedReply = false; throw new Error("response lost"); }
        return reply;
      }
      assert.equal(requestPath, `/channels/${channelId}/messages/${threadId}`);
      return { id: threadId, channel_id: channelId, author: { id: botId }, content: projectContent };
    },
    requestDiscordWorker: (worker, method, requestPath, payload) => {
      if (method === "GET") return { status: 200, data: { roles: requestPath.endsWith(officerId) ? [officerRoleId] : [] } };
      assert.equal(method, "PATCH");
      assert.equal(requestPath, `/channels/${channelId}/messages/${threadId}`);
      assert.equal(JSON.stringify(payload.allowed_mentions), '{"parse":[]}');
      if (failPatch) { failPatch = false; return { status: 503 }; }
      patchCount++;
      projectContent = payload.content;
      return { status: 200, data: { id: threadId, content: projectContent } };
    },
  });
  return { context, properties, replies, get content() { return projectContent; }, get patches() { return patchCount; }, run: () => context.checkProjectUpdates() };
}

test("updates only provided fields and status, then remembers the command", () => {
  const h = makeHarness({ commands: [[10, authorId, "!企画更新\n開催日時：12月22日 17:00\n最低開催人数:3\nステータス：開催決定"]] });
  assert.equal(h.run(), 1);
  assert.ok(h.content.includes("# 🟢 開催決定！！！"));
  assert.ok(h.content.includes("開催日時：12月22日 17:00"));
  assert.ok(h.content.includes("最低開催人数：3人"));
  assert.ok(h.content.includes("主催者：相談中"));
  assert.ok(h.content.endsWith(original.split("\n").at(-1)));
  assert.equal(h.replies.length, 1);
  assert.equal(h.run(), 0);
  assert.equal(h.patches, 1);
  assert.equal(h.replies.length, 1);
});

test("allows officers, rejects ordinary participants and invalid commands", () => {
  const h = makeHarness({ commands: [
    [10, otherId, "!企画更新\nステータス：中止"],
    [11, authorId, "!企画更新\n最低開催人数：0"],
    [12, officerId, "!企画更新\n開催内容：@everyone **体験会**"],
  ] });
  assert.equal(h.run(), 1);
  assert.ok(h.content.includes("開催内容：@\u200Beveryone \\*\\*体験会\\*\\*"));
  assert.ok(h.content.includes("🟡 開催準備中！"));
  assert.equal(h.patches, 1);
  assert.equal(h.replies.length, 3);
  assert.match(h.replies[0].content, /発案者と役員/);
  assert.match(h.replies[1].content, /入力内容/);
});

test("retries failed edits without moving the cursor", () => {
  const h = makeHarness({ failPatch: true, commands: [[10, authorId, "!企画更新\nステータス：参加者募集中"]] });
  assert.throws(h.run, /未完了/);
  assert.equal(h.properties.size, 0);
  assert.equal(h.run(), 1);
  assert.equal(h.patches, 1);
});

test("recovers a lost reply response without duplicating the edit or reply", () => {
  const h = makeHarness({ failReply: true, commands: [[10, authorId, "!企画更新\n開催形式：対面"]] });
  assert.throws(h.run, /未完了/);
  assert.equal(h.run(), 1);
  assert.equal(h.patches, 1);
  assert.equal(h.replies.length, 1);
});

test("keeps links and updated fields within the Discord length limit", () => {
  const long = original.replace("アイデア本文", "あ".repeat(2000 - original.length + "アイデア本文".length));
  const h = makeHarness({ content: long, commands: [[10, authorId, "!企画更新\n開催内容：" + "新".repeat(200)]] });
  assert.equal(long.length, 2000);
  assert.equal(h.run(), 1);
  assert.ok(h.content.length <= 2000);
  assert.ok(h.content.includes("開催内容：" + "新".repeat(200)));
  assert.ok(h.content.endsWith(original.split("\n").at(-1)));
});
