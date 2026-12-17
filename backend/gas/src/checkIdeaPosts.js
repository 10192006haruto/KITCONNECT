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
    const { settings, ideas } = openIdeaCheckSheets(spreadsheetId);
    const { guideId, checkpoint, guildId, announcementChannelId } =
      readIdeaCheckSettings(settings);
    const discord = {
      guildId,
      channelId,
      announcementChannelId: readIdeaCheckId(
        announcementChannelId,
        "Settings の announcement_channel_id",
      ),
      worker,
    };
    const afterMessageId = checkpoint?.id || guideId;

    const messages = fetchNewIdeaCheckMessages(
      channelId,
      afterMessageId,
      worker,
    );
    const candidates = messages.filter((message) =>
      isIdeaCheckCandidate(message, guideId),
    );
    const saved = appendIdeaCheckPosts(ideas, candidates);

    if (messages.length > 0) {
      // Advance the checkpoint only after the discussion artifacts are saved.
      prepareIdeaCheckDiscussions(ideas, candidates, discord);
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
