// Run on a time-driven trigger as well as after an officer's decision.
function publishPendingProjects() {
  return publishProjects_();
}

function publishProjects_(selectedIdeaId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const worker = readDiscordWorkerConfig(properties);
    const spreadsheet = SpreadsheetApp.openById(readIdeaCheckProperty(properties, "SPREADSHEET_ID"));
    const settings = readIdeaCheckSettings(openIdeaCheckSettings(spreadsheet));
    const table = getIdeaCheckTable(spreadsheet, "Ideas", [
      "idea_id", "author_id", "thread_id", "status", "venue_required",
      "venue_decided_by", "venue_decided_at", "project_message_id", "project_thread_id",
    ]);
    const { sheet, columns } = table;
    const pending = sheet.getDataRange().getValues().slice(1).filter(row =>
      row[columns.status] === "VENUE_DECIDED" &&
      (!selectedIdeaId || String(row[columns.idea_id]).trim() === selectedIdeaId),
    );
    if (!pending.length) return 0;

    const channelId = readIdeaCheckId(properties.getProperty("DISCORD_IDEA_CHANNEL_ID"), "DISCORD_IDEA_CHANNEL_ID");
    const projectChannelId = readIdeaCheckId(settings.projectChannelId, "Settings の project_channel_id");
    if ([channelId, settings.officerChannelId].includes(projectChannelId)) {
      throw new Error("企画投稿チャンネルはアイデア・役員用チャンネルと分離してください。");
    }
    const channel = fetchIdeaCheckData(`/channels/${projectChannelId}`, worker);
    if (channel.id !== projectChannelId || channel.guild_id !== settings.guildId || channel.type !== 0) {
      throw new Error("企画投稿チャンネルの設定が正しくありません。");
    }
    const discord = { worker, botId: fetchIdeaCheckBotId(worker), messageHistory: new Map() };
    let published = 0;
    let failed = false;
    for (const row of pending) {
      try {
        const ideaId = readIdeaCheckId(row[columns.idea_id], "Ideas の idea_id");
        publishProject_(table, ideaId, settings, channelId, projectChannelId, discord);
        published++;
      } catch (error) {
        failed = true;
        console.error(`企画公開失敗: ${row[columns.idea_id]}: ${error.message}`);
      }
    }
    if (failed) throw new Error("未完了の企画公開があります。再実行してください。");
    return published;
  } finally {
    lock.releaseLock();
  }
}

function publishProject_(table, ideaId, settings, channelId, projectChannelId, discord) {
  const { sheet, columns } = table;
  const record = findVenueIdea_(table, ideaId);
  const row = record.values;
  const authorId = readIdeaCheckId(row[columns.author_id], "Ideas の author_id");
  const threadId = readIdeaCheckId(row[columns.thread_id], "Ideas の thread_id");
  const required = row[columns.venue_required];
  if (!["TRUE", "FALSE"].includes(required) || !isIdeaCheckDiscordId(row[columns.venue_decided_by]) || !Number.isFinite(Date.parse(row[columns.venue_decided_at]))) {
    throw new Error("会場判断が正しくありません。");
  }
  const save = (column, value) => {
    const current = findVenueIdea_(table, ideaId);
    sheet.getRange(current.rowNumber, columns[column] + 1).setNumberFormat("@").setValue(value);
    SpreadsheetApp.flush();
  };
  const sourceUrl = `https://discord.com/channels/${settings.guildId}/${channelId}/${ideaId}`;
  const sourceLine = `[🔗 元のアイデアを見る](${sourceUrl})`;
  let messageId = row[columns.project_message_id];
  if (!messageId) {
    const source = fetchNewIdeaCheckMessages(channelId, ideaId.replace(/[1-9]0*$/, digits => String(Number(digits[0]) - 1) + "9".repeat(digits.length - 1)), discord.worker).find(message => message.id === ideaId);
    if (!source || source.author?.id !== authorId) throw new Error("元のアイデア投稿が見つかりません。");
    const title = buildIdeaCheckTitle(source).replace(/@/g, "@\u200B");
    const content = buildIdeaCheckMessageContent(
      `## 企画下書き\n**${title}**\n発案者: <@${authorId}>\nやりたいこと:`,
      source.poll ? (source.content || "").replace(/@/g, "@\u200B") : "元のアイデアを転送しました。",
      ["主催者: 相談中", "日時: 相談中", "最低開催人数: 相談中", "開催形式: 相談中", "内容: 相談中", required === "TRUE" ? "会場調整中" : "会場を借りない", `[💬 元の議論を見る](https://discord.com/channels/${settings.guildId}/${threadId})`, ...(source.poll ? [sourceLine] : [])].join("\n"),
    );
    const message = postIdeaCheckMessage(projectChannelId, ideaId, discord, {
      nonce: `p${ideaId}`, content, allowed_mentions: { parse: [] },
      ...(source.poll ? {} : { message_reference: { type: 1, message_id: ideaId, channel_id: channelId } }),
    }, item => {
      const content = item.content;

      if (
        typeof content !== "string" ||
        !content.startsWith("## 企画下書き\n")
      ) {
        return false;
      }

      const reference = item.message_reference;

      const forwarded =
        reference?.type === 1 &&
        reference.message_id === ideaId &&
        reference.channel_id === channelId;

      if (reference != null) {
        return forwarded;
      }

      return (
        content.endsWith(sourceLine) ||
        content.endsWith(`元の投稿 <${sourceUrl}>`)
      );
    });
    messageId = readIdeaCheckId(message.id, "企画公開投稿ID");
    save("project_message_id", messageId);
  }
  messageId = readIdeaCheckId(messageId, "Ideas の project_message_id");
  let projectThreadId = row[columns.project_thread_id];
  if (!projectThreadId) {
    const discussion = fetchIdeaCheckData(`/channels/${threadId}`, discord.worker);
    if (discussion.id !== threadId || discussion.parent_id !== channelId || typeof discussion.name !== "string" || !discussion.name.trim()) {
      throw new Error("元の議論用スレッド名を取得できませんでした。");
    }
    const title = discussion.name.trim().slice(0, 100).replace(/[\uD800-\uDBFF]$/, "");
    const thread = createIdeaCheckThread(messageId, title, { channelId: projectChannelId, worker: discord.worker });
    if (thread.id !== messageId) throw new Error("企画スレッドIDが一致しません。");
    projectThreadId = thread.id;
    save("project_thread_id", projectThreadId);
  }
  if (projectThreadId !== messageId) throw new Error("保存済み企画スレッドIDが一致しません。");
  save("status", "PROJECT_CREATED");
}
