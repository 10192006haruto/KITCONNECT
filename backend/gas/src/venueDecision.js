function recordVenueDecision_(interaction) {
  const { action, ideaId, userId, guildId } = interaction || {};

  const failure = (code, message) => ({
    ok: false,
    code,
    message,
  });

  if (
    !["venue_required", "venue_not_required"].includes(action) ||
    ![ideaId, userId, guildId].every(isIdeaCheckDiscordId)
  ) {
    return failure("INVALID_REQUEST", "操作情報が正しくありません。");
  }

  const lock = LockService.getScriptLock();
  let locked = false;

  try {
    lock.waitLock(10000);
    locked = true;

    const properties = PropertiesService.getScriptProperties();

    const spreadsheetId = readIdeaCheckProperty(
      properties,
      "SPREADSHEET_ID",
    );

    const worker = readDiscordWorkerConfig(properties);
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const settings = readIdeaCheckSettings(
      openIdeaCheckSettings(spreadsheet),
    );

    if (settings.guildId !== guildId) {
      return failure("FORBIDDEN", "対象外のサーバーです。");
    }

    const officerRoleId = readIdeaCheckId(
      settings.officerRoleId,
      "Settings の officer_role_id",
    );

    const member = requestDiscordWorker(
      worker,
      "GET",
      `/guilds/${guildId}/members/${userId}`,
    );

    if (member.status === 404 && member.code === 10007) {
      return failure("FORBIDDEN", "サーバーのメンバーではありません。");
    }

    if (member.status !== 200) {
      throw new Error(`Member check HTTP ${member.status}`);
    }

    if (
      !Array.isArray(member.data?.roles) ||
      !member.data.roles.includes(officerRoleId)
    ) {
      return failure("FORBIDDEN", "会場判断は役員のみ操作できます。");
    }

    const table = getIdeaCheckTable(spreadsheet, "Ideas", [
      "idea_id",
      "status",
      "officer_message_id",
      "officer_thread_id",
      "venue_required",
      "venue_decided_by",
      "venue_decided_at",
    ]);

    let record = findVenueIdea_(table, ideaId);

    if (!record) {
      return failure("IDEA_NOT_FOUND", "対象のアイデアが見つかりません。");
    }

    const officerMessageId = record.values[
      table.columns.officer_message_id
    ];

    const officerThreadId = record.values[
      table.columns.officer_thread_id
    ];

    if (
      !isIdeaCheckDiscordId(officerMessageId) ||
      officerMessageId !== officerThreadId
    ) {
      return failure(
        "OFFICER_THREAD_NOT_FOUND",
        "役員用スレッドの準備が完了していません。",
      );
    }

    const status = record.values[table.columns.status];

    if (!["OPEN", "VENUE_DECIDED", "PROJECT_CREATED"].includes(status)) {
      throw new Error("Invalid idea status");
    }

    const fields = [
      "venue_required",
      "venue_decided_by",
      "venue_decided_at",
    ];

    let [required, decidedBy, decidedAt] =
      fields.map(field => record.values[table.columns[field]]);

    const alreadyDecided = required !== "";

    if (alreadyDecided) {
      if (
        !["TRUE", "FALSE"].includes(required) ||
        !isIdeaCheckDiscordId(decidedBy) ||
        typeof decidedAt !== "string" ||
        !Number.isFinite(Date.parse(decidedAt))
      ) {
        throw new Error("Invalid stored venue decision");
      }
    } else {
      if (status !== "OPEN" || decidedBy !== "" || decidedAt !== "") {
        throw new Error("Inconsistent venue decision");
      }

      required = action === "venue_required" ? "TRUE" : "FALSE";
      decidedBy = userId;
      decidedAt = new Date().toISOString();

      const firstColumn = table.columns.venue_required;

      if (
        table.columns.venue_decided_by !== firstColumn + 1 ||
        table.columns.venue_decided_at !== firstColumn + 2
      ) {
        throw new Error("Venue columns must be adjacent");
      }

      table.sheet
        .getRange(record.rowNumber, firstColumn + 1, 1, 3)
        .setNumberFormat("@")
        .setValues([[required, decidedBy, decidedAt]]);

      SpreadsheetApp.flush();
    }

    // 判断の保存後に行を再取得する。
    record = findVenueIdea_(table, ideaId);

    if (
      !record ||
      record.values[table.columns.venue_required] !== required ||
      record.values[table.columns.venue_decided_by] !== decidedBy ||
      record.values[table.columns.venue_decided_at] !== decidedAt
    ) {
      throw new Error("Venue decision write verification failed");
    }

    const currentStatus = record.values[table.columns.status];

    if (currentStatus === "OPEN") {
      table.sheet
        .getRange(record.rowNumber, table.columns.status + 1)
        .setNumberFormat("@")
        .setValue("VENUE_DECIDED");

      SpreadsheetApp.flush();
    } else if (!["VENUE_DECIDED", "PROJECT_CREATED"].includes(currentStatus)) {
      throw new Error("Invalid current idea status");
    }

    const label = required === "TRUE"
      ? "会場を借りる"
      : "会場を借りない";

    return {
      ok: true,
      code: alreadyDecided ? "ALREADY_DECIDED" : "OK",
      idea_id: ideaId,
      venue_required: required,
      venue_decided_by: decidedBy,
      venue_decided_at: decidedAt,
      message: alreadyDecided
        ? `すでに「${label}」で判断が確定しています。`
        : `「${label}」として記録しました。`,
    };

  } catch {
    console.error(`Venue decision failed: ${ideaId}`);

    return failure(
      "VENUE_DECISION_FAILED",
      "会場判断に失敗しました。時間をおいて再度お試しください。",
    );
  } finally {
    if (locked) {
      lock.releaseLock();
    }
  }
}

function findVenueIdea_({ sheet, columns }, ideaId) {
  const [, ...rows] = sheet.getDataRange().getValues();

  const matches = rows
    .map((values, index) => ({
      values,
      rowNumber: index + 2,
    }))
    .filter(record =>
      typeof record.values[columns.idea_id] === "string" &&
      record.values[columns.idea_id].trim() === ideaId
    );

  if (matches.length > 1) {
    throw new Error("Duplicate idea_id");
  }

  return matches[0] || null;
}
