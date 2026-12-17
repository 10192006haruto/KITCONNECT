function checkIdeaPosts() {
  const properties = PropertiesService.getScriptProperties();
  const botToken = readIdeaCheckProperty(properties, "DISCORD_BOT_TOKEN");
  const channelId = readIdeaCheckId(
    readIdeaCheckProperty(properties, "DISCORD_IDEA_CHANNEL_ID"),
    "DISCORD_IDEA_CHANNEL_ID",
  );
  const spreadsheetId = readIdeaCheckProperty(properties, "SPREADSHEET_ID");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const settings = getIdeaCheckTable(spreadsheet, "Settings", [
      "key",
      "value",
    ]);
    const ideas = getIdeaCheckTable(spreadsheet, "Ideas", [
      "idea_id",
      "author_id",
      "status",
      "created_at",
    ]);
    const { guideId, checkpoint } = readIdeaCheckSettings(settings);
    const afterMessageId = checkpoint?.id || guideId;

    const messages = fetchNewIdeaCheckMessages(
      channelId,
      afterMessageId,
      botToken,
    );
    const candidates = messages.filter((message) =>
      isIdeaCheckCandidate(message, guideId),
    );
    const saved = appendIdeaCheckPosts(ideas, candidates);

    if (messages.length > 0) {
      // Commit the idea rows before moving the cursor so a failed run can be retried.
      SpreadsheetApp.flush();
      writeIdeaCheckCheckpoint(
        settings,
        checkpoint,
        messages[messages.length - 1].id,
      );
      SpreadsheetApp.flush();
    }

    console.log(
      `取得件数 ${messages.length}、対象件数 ${candidates.length}、新規登録件数 ${saved.length}`,
    );
    console.log(JSON.stringify(saved));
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

function readIdeaCheckId(value, field) {
  const id = typeof value === "string" ? value.trim() : "";
  if (!/^\d{17,20}$/.test(id)) {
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

  rows.forEach((row, index) => {
    const key = row[columns.key];
    if (key !== "guide_message_id" && key !== "last_idea_message_id") {
      return;
    }
    if (settings.has(key)) {
      throw new Error(`Settings に ${key} が重複しています。`);
    }
    settings.set(key, { value: row[columns.value], rowNumber: index + 2 });
  });

  const guideId = readIdeaCheckId(
    settings.get("guide_message_id")?.value,
    "Settings の guide_message_id",
  );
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
  return { guideId, checkpoint };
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
  }
  return saved;
}

function writeIdeaCheckCheckpoint({ sheet, columns }, checkpoint, messageId) {
  const row = checkpoint?.rowNumber ?? sheet.getLastRow() + 1;
  if (!checkpoint) {
    ensureIdeaCheckRows(sheet, row);
    sheet.getRange(row, columns.key + 1).setValue("last_idea_message_id");
  }
  sheet
    .getRange(row, columns.value + 1)
    .setNumberFormat("@")
    .setValue(messageId);
}

function ensureIdeaCheckRows(sheet, lastRequiredRow) {
  const maxRows = sheet.getMaxRows();
  if (lastRequiredRow > maxRows) {
    sheet.insertRowsAfter(maxRows, lastRequiredRow - maxRows);
  }
}

function fetchNewIdeaCheckMessages(channelId, afterMessageId, botToken) {
  const pageSize = 100;
  const messages = [];
  let beforeQuery = "";

  while (true) {
    const page = fetchIdeaCheckData(
      `/channels/${channelId}/messages?limit=${pageSize}${beforeQuery}`,
      botToken,
    );

    // Discord returns the newest message first. Stop at the previous checkpoint.
    for (const message of page) {
      if (!isIdeaCheckIdAfter(message.id, afterMessageId)) {
        return messages.reverse();
      }
      messages.push(message);
    }

    if (page.length < pageSize) {
      return messages.reverse();
    }
    beforeQuery = `&before=${page[page.length - 1].id}`;
  }
}

function isIdeaCheckIdAfter(messageId, afterMessageId) {
  if (messageId.length !== afterMessageId.length) {
    return messageId.length > afterMessageId.length;
  }
  return messageId > afterMessageId;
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

function fetchIdeaCheckData(path, botToken) {
  const response = UrlFetchApp.fetch(`https://discord.com/api/v10${path}`, {
    headers: { Authorization: `Bot ${botToken}` },
    followRedirects: false,
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  if (status !== 200) {
    throw new Error(`Discord API GET ${path} が HTTP ${status} を返しました。`);
  }
  return JSON.parse(response.getContentText());
}
