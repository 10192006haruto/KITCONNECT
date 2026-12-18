function checkIdeaPosts() {
  const properties = PropertiesService.getScriptProperties();
  const worker = readDiscordWorkerConfig(properties);
  const channelId = readIdeaCheckProperty(
    properties,
    "DISCORD_IDEA_CHANNEL_ID",
  );
  if (!isIdeaCheckDiscordId(channelId)) {
    throw new Error(
      "DISCORD_IDEA_CHANNEL_ID にDiscordのチャンネルIDを設定してください。",
    );
  }
  const spreadsheetId = readIdeaCheckProperty(properties, "SPREADSHEET_ID");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const settings = openIdeaCheckSettings(spreadsheet);
    const { guideId, checkpoint, guildId, officerChannelId, officerRoleId } = readIdeaCheckSettings(settings);
    const afterMessageId = checkpoint?.id || guideId;

    const messages = fetchNewIdeaCheckMessages(
      channelId,
      afterMessageId,
      worker,
    );
    const candidates = messages.filter((message) =>
      isIdeaCheckCandidate(message, guideId),
    );
    let saved = [];

    if (candidates.length > 0) {
      const officerChannel = readIdeaCheckId(
        officerChannelId,
        "Settings の officer_channel_id",
      );
      readIdeaCheckId(
        officerRoleId,
        "Settings の officer_role_id",
      );

      if (officerChannel === channelId) {
        throw new Error("役員用チャンネルとアイデア投稿チャンネルは分離してください。");
      }

      const officerChannelData = fetchIdeaCheckData(
        `/channels/${officerChannel}`,
        worker,
      );

      if (
        officerChannelData.id !== officerChannel ||
        officerChannelData.guild_id !== guildId ||
        officerChannelData.type !== 0
      ) {
        throw new Error("役員用チャンネルの設定が正しくありません。");
      }
      const ideas = openIdeaCheckIdeas(spreadsheet);
      saved = appendIdeaCheckPosts(ideas, candidates);
      // Advance the checkpoint only after all discussion setup succeeds.
      prepareIdeaCheckDiscussions(ideas, candidates, {
        guildId,
        channelId,
        officerChannelId: officerChannel,
        worker,
      });
    }

    if (messages.length > 0) {
      writeIdeaCheckCheckpoint(
        settings,
        checkpoint,
        messages[messages.length - 1].id,
      );
    }

    console.log(
      `取得件数 ${messages.length}、対象件数 ${candidates.length}、新規登録件数 ${saved.length}`,
    );
    return saved;
  } finally {
    lock.releaseLock();
  }
}

function readIdeaCheckProperty(properties, key) {
  const value = properties.getProperty(key)?.trim();
  if (!value) {
    throw new Error(`スクリプト プロパティに ${key} を設定してください。`);
  }
  return value;
}

function isIdeaCheckCandidate(message, guideId) {
  const { author } = message;
  return (
    message.id !== guideId &&
    message.type === 0 &&
    !message.webhook_id &&
    Boolean(author?.id) &&
    !author.bot &&
    !author.system
  );
}
