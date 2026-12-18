function recordIdeaPosts() {
  const properties = PropertiesService.getScriptProperties();
  const worker = readDiscordWorkerConfig(properties);
  const spreadsheetId = readIdeaCheckProperty(properties, "SPREADSHEET_ID");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const { settings, ideas } = openIdeaCheckSheets(spreadsheetId);
    const { guideId, checkpoint } = readIdeaCheckSettings(settings);
    const messages = fetchIdeaCheckMessagePages(checkpoint?.id || guideId, (query) =>
      fetchDiscordWorkerIdeaMessages(worker, query),
    );
    const candidates = messages.filter((message) => isIdeaCheckCandidate(message, guideId));
    const saved = appendIdeaCheckPosts(ideas, candidates);

    // Keep the remaining posts eligible for the discussion workflow.
    console.log(`取得件数 ${messages.length}、対象件数 ${candidates.length}、新規登録件数 ${saved.length}`);
    return saved;
  } finally {
    lock.releaseLock();
  }
}
