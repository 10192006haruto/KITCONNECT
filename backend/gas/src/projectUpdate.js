const projectUpdateFields = {
  主催者: "👑 主催者",
  開催日時: "📅 開催日時",
  最低開催人数: "👥 最低開催人数",
  開催形式: "🌐 開催形式",
  開催内容: "📝 開催内容",
  会場: "🏫 会場",
};

const projectUpdateStatuses = {
  開催準備中: "🟡 開催準備中！",
  参加者募集中: "🔵 参加者募集中！！",
  開催決定: "🟢 開催決定！！！",
  開催終了: "🟣 開催終了！",
  中止: "🔴 中止",
};

const projectUpdateReplies = {
  updated: "🔨 おおお！！企画が育ってきたぞ！！！\n\n企画情報を更新しました！",
  invalid: "入力内容を確認してね！ `!企画更新` に続けて項目名と値を1行ずつ書いてください。",
  forbidden: "企画情報を変更できるのは発案者と役員です。",
  tooLong: "企画情報を更新できませんでした。入力内容を短くして再度お試しください。",
  unsupported: "この企画の公開メッセージは更新に対応していません。",
};

const projectUpdateGuide = [
  "# 📝 企画情報を育てよう！！！",
  "",
  "話し合いで決まったことを、元の企画メッセージに反映できるぞ！",
  "",
  "## 💡 やり方",
  "",
  "発案者・役員は、下の入力例をコピーして、変更したい項目だけ残してこのスレッドに投稿してね！",
  "",
  "```text",
  "!企画更新",
  "主催者：ふら",
  "開催日時：12月22日 17:00",
  "最低開催人数：3人",
  "開催形式：対面",
  "開催内容：ラズパイ体験会",
  "会場：ACT314",
  "ステータス：参加者募集中",
  "```",
  "",
  "## 🚦 ステータスを変更しよう！",
  "",
  "- 🟡 開催準備中",
  "- 🔵 参加者募集中",
  "- 🟢 開催決定",
  "- 🟣 開催終了",
  "- 🔴 中止",
  "",
  "コマンドを送ったら、はぶぽむが企画情報を更新するよ！",
  "-# 入力しなかった項目はそのまま。反映されるまで少し待ってね。",
].join("\n");

function parseProjectUpdate_(content) {
  if (typeof content !== "string") return null;
  const [command, ...lines] = content.trim().split(/\r\n|\r|\n/);
  if (command !== "!企画更新") return null;
  const updates = {};
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = /^([^：:]+)[：:]\s*(.+)$/.exec(line.trim());
    if (!match) return false;
    const key = match[1].trim() === "現在のステータス" ? "ステータス" : match[1].trim();
    let value = match[2].trim();
    if (Object.prototype.hasOwnProperty.call(updates, key) || !value) return false;
    if (key === "ステータス") {
      if (!Object.prototype.hasOwnProperty.call(projectUpdateStatuses, value)) return false;
    } else {
      if (!Object.prototype.hasOwnProperty.call(projectUpdateFields, key) || value.length > 250 || /[\u2028\u2029]/.test(value)) return false;
      if (key === "最低開催人数") {
        const count = /^([1-9]\d{0,3})(?:人)?$/.exec(value);
        if (!count) return false;
        value = `${count[1]}人`;
      }
    }
    updates[key] = value;
  }
  return Object.keys(updates).length ? updates : false;
}

function buildUpdatedProjectContent_(content, updates) {
  if (typeof content !== "string" || !projectPublicationTitles.some(title => content.startsWith(`# ${title}\n`))) {
    return undefined;
  }
  const lines = content.split("\n");
  const statusHeader = lines.indexOf("## 🚦 現在のステータス");
  const infoHeader = lines.indexOf("## 📋 企画の情報");
  const endHeader = lines.indexOf("## 🚀 さあ、実現に向けて動き出そう！！！");
  if (statusHeader < 0 || infoHeader <= statusHeader || endHeader <= infoHeader) {
    return undefined;
  }
  for (const [key, value] of Object.entries(updates)) {
    if (key === "ステータス") {
      const statusLine = lines.findIndex((line, index) => index > statusHeader && index < infoHeader &&
        Object.values(projectUpdateStatuses).some(status => line === status || line === `# ${status}`));
      if (statusLine < 0) return undefined;
      lines[statusLine] = `# ${projectUpdateStatuses[value]}`;
      // Keep the invitation consistent with the currently displayed status.
      const invitation = lines.findIndex((line, index) => index > statusHeader && index < infoHeader &&
        ["まだまだみんなのアイデアを募集中！！！", "興味のあるメンバーを募集中！！！", "開催に向けて準備しよう！！！", "みんなの挑戦、無事に終了！！！", "また次の挑戦で会おう！！！"].includes(line));
      if (invitation >= 0) {
        lines[invitation] = ({
          開催準備中: "まだまだみんなのアイデアを募集中！！！",
          参加者募集中: "興味のあるメンバーを募集中！！！",
          開催決定: "開催に向けて準備しよう！！！",
          開催終了: "みんなの挑戦、無事に終了！！！",
          中止: "また次の挑戦で会おう！！！",
        })[value];
      }
      continue;
    }
    const prefix = `- ${projectUpdateFields[key]}：`;
    const index = lines.findIndex((line, position) => position > infoHeader && position < endHeader && line.startsWith(prefix));
    if (index < 0) return undefined;
    lines[index] = prefix + escapeOfficerMarkdown(value);
  }
  const updated = lines.join("\n");
  if (updated.length <= 2000) return updated;

  // Only shorten the quoted excerpt. Preserve the original links and metadata.
  const quoteStart = lines.indexOf("元のアイデア：") + 1;
  if (quoteStart <= 0 || !lines[quoteStart]?.startsWith("> ")) return null;
  let quoteEnd = quoteStart;
  while (lines[quoteEnd]?.startsWith("> ")) quoteEnd++;
  const quote = lines.slice(quoteStart, quoteEnd).join("\n");
  const budget = quote.length - (updated.length - 2000) - 1;
  if (budget < 2) return null;
  const excerpt = quote.slice(0, budget).replace(/[\uD800-\uDBFF]$/, "").replace(/\\+$/, "");
  lines.splice(quoteStart, quoteEnd - quoteStart, excerpt + "…");
  const shortened = lines.join("\n");
  return shortened.length <= 2000 ? shortened : null;
}

// Run manually or attach a separate time-driven trigger for project commands.
function checkProjectUpdates() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const worker = readDiscordWorkerConfig(properties);
    const spreadsheet = SpreadsheetApp.openById(readIdeaCheckProperty(properties, "SPREADSHEET_ID"));
    const settings = readIdeaCheckSettings(openIdeaCheckSettings(spreadsheet));
    const projectChannelId = readIdeaCheckId(settings.projectChannelId, "Settings の project_channel_id");
    const officerRoleId = readIdeaCheckId(settings.officerRoleId, "Settings の officer_role_id");
    const { sheet, columns } = getIdeaCheckTable(spreadsheet, "Ideas", [
      "author_id", "status", "project_message_id", "project_thread_id",
    ]);
    const projects = sheet.getDataRange().getValues().slice(1)
      .filter(row => row[columns.status] === "PROJECT_CREATED");
    if (!projects.length) return 0;
    const botId = fetchIdeaCheckBotId(worker);
    const discord = { worker, botId, messageHistory: new Map() };
    let updated = 0;
    let failed = false;
    for (const row of projects) {
      try {
        const threadId = readIdeaCheckId(row[columns.project_thread_id], "Ideas の project_thread_id");
        const messageId = readIdeaCheckId(row[columns.project_message_id], "Ideas の project_message_id");
        const authorId = readIdeaCheckId(row[columns.author_id], "Ideas の author_id");
        if (threadId !== messageId) throw new Error("企画スレッドIDが一致しません。");
        const checkpointKey = `PROJECT_UPDATE_CURSOR_${threadId}`;
        const checkpoint = properties.getProperty(checkpointKey) || threadId;
        const messages = fetchNewIdeaCheckMessages(threadId, checkpoint, worker);
        for (const message of messages) {
          if (isIdeaCheckCandidate(message, "")) {
            const updates = parseProjectUpdate_(message.content);
            if (updates !== null) {
              const result = applyProjectUpdate_(message, updates, { threadId, messageId, authorId, projectChannelId, officerRoleId, guildId: settings.guildId, discord });
              if (result === "updated") updated++;
              postIdeaCheckMessage(threadId, message.id, discord, {
                nonce: `u${message.id}`,
                content: projectUpdateReplies[result],
                allowed_mentions: { parse: [], replied_user: false },
                message_reference: { message_id: message.id, fail_if_not_exists: true },
              }, item => item.message_reference?.message_id === message.id && Object.values(projectUpdateReplies).includes(item.content));
            }
          }
          properties.setProperty(checkpointKey, message.id);
        }
      } catch (error) {
        failed = true;
        console.error(`企画情報更新失敗: ${row[columns.project_thread_id]}: ${error.message}`);
      }
    }
    console.log(`企画情報更新件数 ${updated}`);
    if (failed) throw new Error("未完了の企画情報更新があります。再実行してください。");
    return updated;
  } finally {
    lock.releaseLock();
  }
}

function applyProjectUpdate_(message, updates, context) {
  const { messageId, authorId, projectChannelId, officerRoleId, guildId, discord } = context;
  const { worker, botId } = discord;
  const userId = readIdeaCheckId(message.author.id, "更新者ID");
  if (userId !== authorId) {
    const member = requestDiscordWorker(worker, "GET", `/guilds/${guildId}/members/${userId}`);
    if (member.status === 404 && member.code === 10007) return "forbidden";
    if (member.status !== 200) throw new Error(`役員権限取得失敗: HTTP ${member.status}`);
    if (!Array.isArray(member.data?.roles) || !member.data.roles.includes(officerRoleId)) return "forbidden";
  }
  if (!updates) return "invalid";
  const path = `/channels/${projectChannelId}/messages/${messageId}`;
  const project = fetchIdeaCheckData(path, worker);
  if (project.id !== messageId || project.channel_id !== projectChannelId || project.author?.id !== botId) {
    throw new Error("企画公開メッセージが一致しません。");
  }
  const content = buildUpdatedProjectContent_(project.content, updates);
  if (content === undefined) return "unsupported";
  if (content === null) return "tooLong";
  if (content !== project.content) {
    const result = requestDiscordWorker(worker, "PATCH", path, { content, allowed_mentions: { parse: [] } });
    if (result.status !== 200 || result.data?.id !== messageId || result.data?.content !== content) {
      throw new Error(`企画メッセージ更新失敗: HTTP ${result.status}`);
    }
  }
  return "updated";
}
