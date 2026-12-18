function prepareIdeaCheckDiscussions(ideas, candidates, settings) {
  if (candidates.length === 0) {
    return;
  }

  const records = getIdeaCheckRecords(ideas);
  const discord = {
    ...settings,
    botId: fetchIdeaCheckBotId(settings.worker),
    messageHistory: new Map(),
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
        idea.id,
        record,
        "thread_id",
        thread.id,
      );
    }

    if (!record.initialNoticeId) {
      const notice = postIdeaCheckInitialNotice(idea, threadId, title, discord);
      saveIdeaCheckArtifact(
        ideas,
        idea.id,
        record,
        "initial_notice_id",
        notice.id,
      );
    }

    if (!record.announcementMessageId) {
      const announcement = postIdeaCheckInterestButton(idea, discord);

      saveIdeaCheckArtifact(
        ideas,
        idea.id,
        record,
        "announcement_message_id",
        announcement.id,
      );
    }

    prepareOfficerDiscussion(
      ideas,
      idea,
      record,
      threadId,
      discord,
    );
  }
}

function postIdeaCheckInitialNotice(idea, threadId, title, discord) {
  const summary =
    (idea.content || "").trim().slice(0, 900).replace(/[\uD800-\uDBFF]$/, "") ||
    "詳しくは元の投稿をご覧ください。";
  const heading = "## 議論をはじめよう";
  const sourceUrl = `https://discord.com/channels/${discord.guildId}/${discord.channelId}/${idea.id}`;
  const sourceLine = `元の投稿 <${sourceUrl}>`;
  const before = [
    heading,
    `@here <@${idea.author.id}>`,
    `**${title.replace(/@/g, "@\u200B")}**`,
  ].join("\n");
  const after = [
    "想定人数や最低開催人数を、このスレッドで相談しましょう。",
    sourceLine,
  ].join("\n");
  return postIdeaCheckMessage(
    threadId,
    idea.id,
    discord,
    {
      nonce: `i${idea.id}`,
      content: buildIdeaCheckMessageContent(
        before,
        summary.replace(/@/g, "@\u200B"),
        after,
      ),
      allowed_mentions: { parse: ["everyone"], users: [idea.author.id] },
    },
    (message) =>
      message.content?.startsWith(heading) &&
      message.content.endsWith(sourceLine),
  );
}

function buildIdeaCheckMessageContent(before, summary, after) {
  const available = 2000 - before.length - after.length - 2;
  const excerpt =
    summary.length > available
      ? `${summary.slice(0, available - 1).replace(/[\uD800-\uDBFF]$/, "")}…`
      : summary;
  return [before, excerpt, after].join("\n");
}

function buildIdeaCheckTitle(idea) {
  const firstLine = (idea.content || "").trim().split(/\r?\n/, 1)[0].trim();
  const title = firstLine
    .slice(0, 100)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();
  return title || `アイデア ${idea.id}`;
}


function postIdeaCheckInterestButton(idea, discord) {
  const customId = `interest:${idea.id}`;

  return postIdeaCheckMessage(
    discord.channelId,
    idea.id,
    discord,
    {
      nonce: `a${idea.id}`,
      content: "興味がある人は、ぜひ一緒に話しましょう！",
      message_reference: {
        message_id: idea.id,
        fail_if_not_exists: true,
      },
      allowed_mentions: {
        parse: [],
        replied_user: false,
      },
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 1,
              label: "気になる",
              custom_id: customId,
            },
          ],
        },
      ],
    },
    (message) =>
      message.message_reference?.message_id === idea.id &&
      (message.components || []).some((row) =>
        (row.components || []).some(
          (component) => component.custom_id === customId,
        ),
      ),
  );
}
