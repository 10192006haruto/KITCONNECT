function prepareOfficerDiscussion(ideas, idea, record, discord) {
  const channelId = readIdeaCheckId(
    discord.officerChannelId,
    "Settings の officer_channel_id",
  );

  const title = buildIdeaCheckTitle(idea);

  const sourceUrl =
    `https://discord.com/channels/${discord.guildId}/${discord.channelId}/${idea.id}`;

  const sourceLine = `元の投稿 <${sourceUrl}>`;
  const forwardedSourceLine =
    `[🔗 元のアイデアを見る](${sourceUrl})`;

  let messageId = record.officerMessageId;

  if (!messageId) {
    const projectUrl =
      `https://discord.com/channels/${discord.guildId}/${discord.projectChannelId}`;

    const safeTitle = escapeOfficerMarkdown(
      title.replace(/[\r\n\u2028\u2029]+/g, " "),
    );
    const safeSummary = safeTitle;
    const safeAuthorId = readIdeaCheckId(
      idea.author.id,
      "アイデア投稿者ID",
    );

    const before = [
      "# 📣 KITHUB、新企画の予感！！！",
      "",
      `## 💡 【${safeTitle}】`,
      "",
      "## 📋 アイデアの情報",
      "",
      `- 👤 提案者：<@${safeAuthorId}>`,
      `- 📝 アイデア：${safeSummary}`,
      "- 🚦 ステータス：会場確認なう",
      "",
      "## 🔗 関連リンク",
      "",
      `- [💬 やってみよう！](${projectUrl})`,
      `- [📨 元のアイデア投稿](${sourceUrl})`,
      "",
    ].join("\n");

    const after = [
      "",
      "## 🚀 アイデアを実現しよう！",
      "",
      "役員のみなさん、開催に向けた確認をお願いします！",
      "",
      "みんなの「やりたい！」を一緒に形にしていこう！！！",
    ].join("\n");

    const quoteBudget =
      2000 - before.length - after.length - 2;

    const shouldForward = !idea.poll;

    const excerpt = shouldForward
      ? "元のアイデアを転送しました。"
      : buildOfficerQuote(
          idea.content || title,
          quoteBudget,
        );

    const content = [before, excerpt, after].join("\n");

    if (content.length > 2000) {
      throw new Error("役員向け投稿の文字数上限を超えています。");
    }

    const message = postIdeaCheckMessage(
      channelId,
      idea.id,
      discord,
      {
        nonce: `o${idea.id}`,
        content,
        ...(shouldForward
          ? {
              message_reference: {
                type: 1,
                message_id: idea.id,
                channel_id: discord.channelId,
              },
            }
          : {}),
        allowed_mentions: { parse: [] },
      },
      item => {
        const content = item.content;
        if (typeof content !== "string") {
          return false;
        }

        const reference = item.message_reference;

        const forwarded =
          reference?.type === 1 &&
          reference.message_id === idea.id &&
          reference.channel_id === discord.channelId;

        const legacy =
          content.startsWith("## 開催準備の確認\n") &&
          (
            forwarded ||
            content.endsWith(sourceLine) ||
            content.endsWith(forwardedSourceLine)
          );

        const current =
          content.startsWith("# 📣 KITHUB、新企画の予感！！！\n") &&
          content.includes(
            `\n- [📨 元のアイデア投稿](${sourceUrl})\n`,
          );

        return (
          (legacy || current) &&
          (reference == null || forwarded)
        );
      },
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
      content: [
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
      ].join("\n"),
      allowed_mentions: { parse: [] },
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 3,
              label: "借りる！",
              custom_id: requiredId,
            },
            {
              type: 2,
              style: 2,
              label: "借りない！",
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


function escapeOfficerMarkdown(value) {
  return String(value)
    .replace(/@/g, "@\u200B")
    .replace(/([\\`*_~|>#<\[\]()!+\-.])/g, "\\$1")
    .replace(/\r\n?/g, "\n");
}

function buildOfficerQuote(value, budget) {
  if (budget < 3) {
    throw new Error("役員向け投稿の文字数上限を超えています。");
  }

  const quote = String(value)
    .replace(/\r\n?|\u2028|\u2029/g, "\n")
    .split("\n")
    .map(line => "> " + escapeOfficerMarkdown(line))
    .join("\n");

  if (quote.length <= budget) {
    return quote;
  }

  let excerpt = quote
    .slice(0, budget - 1)
    .replace(/[\uD800-\uDBFF]$/, "")
    .replace(/\\+$/, "");

  const lastNewline = excerpt.lastIndexOf("\n");

  if (lastNewline !== -1 &&
      excerpt.slice(lastNewline + 1).length < 2) {
    excerpt = excerpt.slice(0, lastNewline);
  }

  return excerpt + "…";
}
