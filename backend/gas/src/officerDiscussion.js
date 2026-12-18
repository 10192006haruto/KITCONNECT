function prepareOfficerDiscussion(ideas, idea, record, discussionId, discord) {
  const channelId = readIdeaCheckId(
    discord.officerChannelId,
    "Settings の officer_channel_id",
  );

  const title = buildIdeaCheckTitle(idea);

  const sourceUrl =
    `https://discord.com/channels/${discord.guildId}/${discord.channelId}/${idea.id}`;

  const discussionUrl =
    `https://discord.com/channels/${discord.guildId}/${discussionId}`;

  const sourceLine = `元の投稿 <${sourceUrl}>`;

  let messageId = record.officerMessageId;

  if (!messageId) {
    const content = buildIdeaCheckMessageContent(
      `## 開催準備の確認\n**${title.replace(/@/g, "@\u200B")}**`,
      (idea.content || title).replace(/@/g, "@\u200B"),
      `議論用スレッド <${discussionUrl}>\n${sourceLine}`,
    );

    const message = postIdeaCheckMessage(
      channelId,
      idea.id,
      discord,
      {
        nonce: `o${idea.id}`,
        content,
        allowed_mentions: { parse: [] },
      },
      item =>
        item.content?.startsWith("## 開催準備の確認\n") &&
        item.content.endsWith(sourceLine),
    );

    messageId = saveIdeaCheckArtifact(
      ideas,
      idea.id,
      record,
      "officer_message_id",
      message.id,
    );
  }

  messageId = readIdeaCheckId(
    messageId,
    "Ideas の officer_message_id",
  );

  let threadId = record.officerThreadId;

  if (!threadId) {
    const thread = createIdeaCheckThread(
      messageId,
      title,
      {
        channelId,
        worker: discord.worker,
      },
    );

    if (thread.id !== messageId) {
      throw new Error("役員用スレッドIDが確認投稿IDと一致しません。");
    }

    threadId = saveIdeaCheckArtifact(
      ideas,
      idea.id,
      record,
      "officer_thread_id",
      thread.id,
    );
  }

  threadId = readIdeaCheckId(
    threadId,
    "Ideas の officer_thread_id",
  );

  if (threadId !== messageId) {
    throw new Error("保存済みの役員用スレッドIDが正しくありません。");
  }

  const requiredId = `venue_required:${idea.id}`;
  const notRequiredId = `venue_not_required:${idea.id}`;

  postIdeaCheckMessage(
    threadId,
    idea.id,
    discord,
    {
      nonce: `v${idea.id}`,
      content: "会場を借りる必要がありますか？",
      allowed_mentions: { parse: [] },
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 3,
              label: "会場を借りる",
              custom_id: requiredId,
            },
            {
              type: 2,
              style: 2,
              label: "会場を借りない",
              custom_id: notRequiredId,
            },
          ],
        },
      ],
    },
    item => {
      const ids = (item.components || [])
        .flatMap(row => row.components || [])
        .map(component => component.custom_id);

      return ids.includes(requiredId) &&
        ids.includes(notRequiredId);
    },
  );
}
