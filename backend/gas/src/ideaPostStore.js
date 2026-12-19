function openIdeaCheckSheets(spreadsheetId) {
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const settings = openIdeaCheckSettings(spreadsheet);
  const ideas = openIdeaCheckIdeas(spreadsheet);
  return { settings, ideas };
}

function openIdeaCheckSettings(spreadsheet) {
  return getIdeaCheckTable(spreadsheet, "Settings", [
    "key",
    "value",
  ]);
}

function openIdeaCheckIdeas(spreadsheet) {
  return getIdeaCheckTable(spreadsheet, "Ideas", [
    "idea_id",
    "author_id",
    "status",
    "created_at",
    "thread_id",
    "initial_notice_id",
    "announcement_message_id",
    "officer_message_id",
    "officer_thread_id",
  ]);
}

function readIdeaCheckId(value, field) {
  const id = typeof value === "string" ? value.trim() : "";
  if (!isIdeaCheckDiscordId(id)) {
    throw new Error(
      `${field} にDiscord IDを書式なしテキストで設定してください。`,
    );
  }
  return id;
}

function getIdeaCheckTable(spreadsheet, name, requiredColumns) {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) {
    throw new Error(`${name} シートを作成してください。`);
  }

  const width = sheet.getLastColumn();
  const headings =
    width > 0 ? sheet.getRange(1, 1, 1, width).getValues()[0] : [];
  const columns = {};
  for (const heading of requiredColumns) {
    const column = headings.indexOf(heading);
    if (column === -1 || column !== headings.lastIndexOf(heading)) {
      throw new Error(`${name} の1行目に ${heading} 列を1つ設定してください。`);
    }
    columns[heading] = column;
  }
  return { sheet, columns, width };
}

function readIdeaCheckSettings({ sheet, columns }) {
  const [, ...rows] = sheet.getDataRange().getValues();
  const settings = new Map();
  const settingKeys = [
    "guild_id",
    "officer_channel_id",
    "project_channel_id",
    "officer_role_id",
    "guide_message_id",
    "last_idea_message_id",
  ];

  rows.forEach((row, index) => {
    const key = row[columns.key];
    if (!settingKeys.includes(key)) {
      return;
    }
    if (settings.has(key)) {
      throw new Error(`Settings に ${key} が重複しています。`);
    }
    settings.set(key, { value: row[columns.value], rowNumber: index + 2 });
  });

  const settingId = (key) =>
    readIdeaCheckId(settings.get(key)?.value, `Settings の ${key}`);
  const guideId = settingId("guide_message_id");
  const storedCheckpoint = settings.get("last_idea_message_id");
  const checkpoint = storedCheckpoint && {
    rowNumber: storedCheckpoint.rowNumber,
    id:
      storedCheckpoint.value === ""
        ? ""
        : readIdeaCheckId(
            storedCheckpoint.value,
            "Settings の last_idea_message_id",
          ),
  };
  return {
    guideId,
    checkpoint,
    guildId: settingId("guild_id"),
    officerChannelId: settings.get("officer_channel_id")?.value,
    projectChannelId: settings.get("project_channel_id")?.value,
    officerRoleId: settings.get("officer_role_id")?.value,
  };
}

function appendIdeaCheckPosts({ sheet, columns, width }, candidates) {
  if (candidates.length === 0) {
    return [];
  }

  const lastRow = sheet.getLastRow();
  const savedIds = new Set();
  if (lastRow > 1) {
    const ids = sheet
      .getRange(2, columns.idea_id + 1, lastRow - 1, 1)
      .getValues();
    for (const [value] of ids) {
      if (value !== "") {
        savedIds.add(readIdeaCheckId(value, "Ideas の idea_id"));
      }
    }
  }

  const rows = [];
  const saved = [];
  for (const message of candidates) {
    if (savedIds.has(message.id)) {
      continue;
    }
    const row = Array(width).fill("");
    row[columns.idea_id] = message.id;
    row[columns.author_id] = message.author.id;
    row[columns.status] = "OPEN";
    row[columns.created_at] = new Date(message.timestamp).toISOString();
    rows.push(row);
    saved.push({ messageId: message.id, authorId: message.author.id });
    savedIds.add(message.id);
  }

  if (rows.length > 0) {
    const firstRow = lastRow + 1;
    ensureIdeaCheckRows(sheet, lastRow + rows.length);
    for (const column of [
      columns.idea_id,
      columns.author_id,
      columns.created_at,
    ]) {
      sheet.getRange(firstRow, column + 1, rows.length, 1).setNumberFormat("@");
    }
    sheet.getRange(firstRow, 1, rows.length, width).setValues(rows);
    SpreadsheetApp.flush();
  }
  return saved;
}

function writeIdeaCheckCheckpoint(settings, checkpoint, messageId) {
  const { sheet, columns } = settings;
  const currentCheckpoint = readIdeaCheckSettings(settings).checkpoint;
  if (currentCheckpoint?.id !== checkpoint?.id) {
    throw new Error("処理中に Settings の last_idea_message_id が変更されました。");
  }

  const row = currentCheckpoint?.rowNumber ?? sheet.getLastRow() + 1;
  if (!currentCheckpoint) {
    ensureIdeaCheckRows(sheet, row);
    sheet.getRange(row, columns.key + 1).setValue("last_idea_message_id");
  }
  sheet
    .getRange(row, columns.value + 1)
    .setNumberFormat("@")
    .setValue(messageId);
  SpreadsheetApp.flush();
}

function ensureIdeaCheckRows(sheet, lastRequiredRow) {
  const maxRows = sheet.getMaxRows();
  if (lastRequiredRow > maxRows) {
    sheet.insertRowsAfter(maxRows, lastRequiredRow - maxRows);
  }
}

function getIdeaCheckRecords({ sheet, columns }) {
  const [, ...rows] = sheet.getDataRange().getValues();
  const records = new Map();
  rows.forEach((row, index) => {
    const value = row[columns.idea_id];
    if (value === "") {
      return;
    }
    const ideaId = readIdeaCheckId(value, "Ideas の idea_id");
    records.set(ideaId, {
      rowNumber: index + 2,
      threadId: row[columns.thread_id],
      initialNoticeId: row[columns.initial_notice_id],
      announcementMessageId: row[columns.announcement_message_id],
      officerMessageId: row[columns.officer_message_id],
      officerThreadId: row[columns.officer_thread_id],
    });
  });
  return records;
}

function saveIdeaCheckArtifact(ideas, ideaId, record, column, value) {
  const { sheet, columns } = ideas;
  const id = readIdeaCheckId(value, `Ideas の ${column}`);
  let { rowNumber } = record;
  // A sheet editor can reorder rows while the Discord request is in flight.
  const [[currentIdeaId]] = sheet.getRange(rowNumber, columns.idea_id + 1).getValues();
  if (typeof currentIdeaId !== "string" || currentIdeaId.trim() !== ideaId) {
    rowNumber = getIdeaCheckRecords(ideas).get(ideaId)?.rowNumber;
    if (!rowNumber) {
      throw new Error(`Ideas に元投稿 ${ideaId} の行がありません。`);
    }
    record.rowNumber = rowNumber;
  }
  sheet.getRange(rowNumber, columns[column] + 1).setNumberFormat("@").setValue(id);
  SpreadsheetApp.flush();
  return id;
}
