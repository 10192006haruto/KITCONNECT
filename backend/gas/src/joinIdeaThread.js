// Called by the GAS interaction handler after authenticating the Workers-to-GAS request
// and checking that the operation is the "interest" button.
function joinIdeaThread_(interaction) {
  const { ideaId, userId, guildId } = interaction || {};
  if (![ideaId, userId, guildId].every(isIdeaThreadDiscordId_)) {
    return ideaThreadFailure_(
      "INVALID_REQUEST",
      "操作を確認できませんでした。",
    );
  }

  try {
    const properties = PropertiesService.getScriptProperties();
    const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
    if (!spreadsheetId) {
      throw new Error(
        "Missing GAS configuration for idea thread participation.",
      );
    }
    const worker = readDiscordWorkerConfig(properties);

    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const configuredGuildId = normalizeStoredIdeaThreadId_(
      findIdeaThreadValue_(spreadsheet.getSheetByName("Settings"), "key", "value", "guild_id"),
    );
    if (!isIdeaThreadDiscordId_(configuredGuildId)) {
      throw new Error("Settings.guild_id must be a Discord ID stored as text.");
    }
    if (guildId !== configuredGuildId) {
      return ideaThreadFailure_(
        "FORBIDDEN",
        "このサーバーからは参加できません。",
      );
    }

    const threadId = normalizeStoredIdeaThreadId_(
      findIdeaThreadValue_(spreadsheet.getSheetByName("Ideas"), "idea_id", "thread_id", ideaId),
    );
    if (!threadId) {
      return ideaThreadFailure_(
        "THREAD_NOT_FOUND",
        "議論用スレッドが見つかりませんでした。",
      );
    }
    if (!isIdeaThreadDiscordId_(threadId)) {
      throw new Error("Ideas.thread_id must be a Discord ID stored as text.");
    }

    const member = requestDiscordWorker(
      worker,
      "GET",
      `/guilds/${guildId}/members/${userId}`,
    );
    if (member.status === 404 && member.code === 10007) {
      return ideaThreadFailure_(
        "FORBIDDEN",
        "このサーバーのメンバーのみ参加できます。",
      );
    }
    if (member.status !== 200) {
      throw new Error(
        `Member check returned HTTP ${member.status}, code ${member.code}.`,
      );
    }

    // Discord returns 204 for both newly added and existing members.
    const join = requestDiscordWorker(
      worker,
      "PUT",
      `/channels/${threadId}/thread-members/${userId}`,
    );
    if (join.status === 404 && join.code === 10003) {
      return ideaThreadFailure_(
        "THREAD_NOT_FOUND",
        "議論用スレッドが見つかりませんでした。",
      );
    }
    if (join.code === 50083) {
      return ideaThreadFailure_(
        "THREAD_ARCHIVED",
        "議論用スレッドはアーカイブされています。",
      );
    }
    if (join.status !== 204) {
      throw new Error(
        `Adding a thread member returned HTTP ${join.status}, code ${join.code}.`,
      );
    }

    const threadUrl = `https://discord.com/channels/${guildId}/${threadId}`;
    return {
      ok: true,
      threadUrl,
      message: `[💬 議論用スレッドに参加する](${threadUrl})`,
    };
  } catch (error) {
    console.error(
      `Failed to process idea thread participation for ${ideaId}: ${error.message}`,
    );
    return ideaThreadFailure_(
      "JOIN_FAILED",
      "議論用スレッドに参加できませんでした。時間をおいて再度お試しください。",
    );
  }
}

function isIdeaThreadDiscordId_(value) {
  return typeof value === "string" && /^\d{17,20}$/.test(value);
}

function normalizeStoredIdeaThreadId_(value) {
  return typeof value === "string" ? value.trim() : value;
}

function findIdeaThreadValue_(sheet, keyHeader, valueHeader, key) {
  if (!sheet) {
    throw new Error(`Missing sheet for ${keyHeader} and ${valueHeader}.`);
  }
  const [headers, ...rows] = sheet.getDataRange().getValues();
  const keyColumn = headers.indexOf(keyHeader);
  const valueColumn = headers.indexOf(valueHeader);
  if (keyColumn < 0 || valueColumn < 0) {
    throw new Error(
      `Missing columns in ${sheet.getName()}: ${keyHeader}, ${valueHeader}.`,
    );
  }
  return rows.find((row) => normalizeStoredIdeaThreadId_(row[keyColumn]) === key)?.[valueColumn];
}

function ideaThreadFailure_(code, message) {
  return { ok: false, code, message };
}
