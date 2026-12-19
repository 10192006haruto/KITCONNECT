function checkIdeaPosts() {
  const startedAt = Date.now();
  const performance = {};
  let phaseStartedAt = startedAt;

  function measure(key) {
    const now = Date.now();
    performance[key] = now - phaseStartedAt;
    phaseStartedAt = now;
  }

  let outcome = "failed";
  let lock;
  let lockAcquired = false;

  try {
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

    measure("config_ms");

    lock = LockService.getScriptLock();
    lock.waitLock(10000);
    lockAcquired = true;
    measure("lock_wait_ms");
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    measure("spreadsheet_open_ms");
    const settings = openIdeaCheckSettings(spreadsheet);
    const { guideId, checkpoint, guildId, officerChannelId, officerRoleId, projectChannelId } = readIdeaCheckSettings(settings);
    const afterMessageId = checkpoint?.id || guideId;
    measure("settings_read_ms");

    const messages = fetchNewIdeaCheckMessages(
      channelId,
      afterMessageId,
      worker,
    );
    measure("fetch_messages_ms");
    performance.fetched_count = messages.length;

    const candidates = messages.filter((message) =>
      isIdeaCheckCandidate(message, guideId),
    );
    performance.candidate_count = candidates.length;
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

      const projectChannel = readIdeaCheckId(
        projectChannelId,
        "Settings の project_channel_id",
      );

      if ([channelId, officerChannel].includes(projectChannel)) {
        throw new Error("企画チャンネルは他のチャンネルと分離してください。");
      }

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
        projectChannelId: projectChannel,
        worker,
      });
    }

    measure("process_ideas_ms");
    performance.saved_count = saved.length;

    if (messages.length > 0) {
      writeIdeaCheckCheckpoint(
        settings,
        checkpoint,
        messages[messages.length - 1].id,
      );
    }

    measure("checkpoint_ms");

    console.log(
      `取得件数 ${messages.length}、対象件数 ${candidates.length}、新規登録件数 ${saved.length}`,
    );
    outcome = "success";
    return saved;
  } finally {
    try {
      if (lockAcquired) {
        const releaseStartedAt = Date.now();
        try {
          lock.releaseLock();
        } finally {
          performance.lock_release_ms =
            Date.now() - releaseStartedAt;
        }
      }
    } catch (error) {
      outcome = "failed";
      throw error;
    } finally {
      console.log(JSON.stringify({
        event: "idea_poll_performance",
        ...performance,
        outcome,
        total_ms: Date.now() - startedAt,
      }));
    }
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
