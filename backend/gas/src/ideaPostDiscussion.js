function prepareIdeaCheckDiscussions(ideas, candidates, settings) {
  if (candidates.length === 0) {
    return;
  }

  const records = getIdeaCheckRecords(ideas);
  const discord = {
    ...settings,
    botId: fetchIdeaCheckBotId(settings.worker),
  };

  for (const idea of candidates) {
    const record = records.get(idea.id);
    if (!record) {
      throw new Error(`Ideas に元投稿 ${idea.id} の行がありません。`);
    }

    const title = buildIdeaCheckTitle(idea);
    let threadId;
    if (record.threadId) {
      threadId = readIdeaCheckId(record.threadId, "Ideas の thread_id");
    } else {
      const thread = createIdeaCheckThread(idea.id, title, discord);
      threadId = saveIdeaCheckArtifact(
        ideas,
        record.rowNumber,
        "thread_id",
        thread.id,
      );
    }

    const summary =
      (idea.content || "").trim().slice(0, 900).replace(/@/g, "@\u200B") ||
      "詳しくは元の投稿をご覧ください。";
    const text = { title: title.replace(/@/g, "@\u200B"), summary };

    if (!record.initialNoticeId) {
      const notice = postIdeaCheckInitialNotice(idea, threadId, text, discord);
      saveIdeaCheckArtifact(
        ideas,
        record.rowNumber,
        "initial_notice_id",
        notice.id,
      );
    }

    if (!record.announcementMessageId) {
      const announcement = postIdeaCheckAnnouncement(
        idea.id,
        threadId,
        text,
        discord,
      );
      saveIdeaCheckArtifact(
        ideas,
        record.rowNumber,
        "announcement_message_id",
        announcement.id,
      );
    }
  }
}

function postIdeaCheckInitialNotice(
  idea,
  threadId,
  { title, summary },
  discord,
) {
  const heading = "## 議論をはじめよう";
  const sourceUrl = `https://discord.com/channels/${discord.guildId}/${discord.channelId}/${idea.id}`;
  const sourceLine = `元の投稿 <${sourceUrl}>`;
  return postIdeaCheckMessage(
    threadId,
    idea.id,
    discord,
    {
      nonce: `i${idea.id}`,
      content: [
        heading,
        `@here <@${idea.author.id}>`,
        `**${title}**`,
        summary,
        "想定人数や最低開催人数を、このスレッドで相談しましょう。",
        sourceLine,
      ].join("\n"),
      allowed_mentions: { parse: ["everyone"], users: [idea.author.id] },
    },
    (message) =>
      message.content?.startsWith(heading) &&
      message.content.endsWith(sourceLine),
  );
}

function postIdeaCheckAnnouncement(
  ideaId,
  threadId,
  { title, summary },
  discord,
) {
  const customId = `interested:${ideaId}`;
  const threadUrl = `https://discord.com/channels/${discord.guildId}/${threadId}`;
  return postIdeaCheckMessage(
    discord.channelId,
    ideaId,
    discord,
    {
      nonce: `a${ideaId}`,
      content: [
        "新しいアイデアが投稿されました！",
        `**${title}**`,
        summary,
        `議論用スレッド <${threadUrl}>`,
      ].join("\n"),
      allowed_mentions: { parse: [] },
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: "気になる", custom_id: customId },
          ],
        },
      ],
    },
    (message) =>
      message.components?.some((row) =>
        row.components?.some((component) => component.custom_id === customId),
      ),
  );
}

function buildIdeaCheckTitle(idea) {
  const firstLine = (idea.content || "").trim().split(/\r?\n/, 1)[0].trim();
  const title = firstLine
    .slice(0, 100)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();
  return title || `アイデア ${idea.id}`;
}
