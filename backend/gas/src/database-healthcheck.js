function databaseHealthCheck() {
  const spreadsheetId = PropertiesService
    .getScriptProperties()
    .getProperty("SPREADSHEET_ID");

  if (!spreadsheetId) {
    throw new Error("SPREADSHEET_ID is not configured.");
  }

  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);

  const requiredSheets = ["Ideas", "Settings"];

  for (const name of requiredSheets) {
    if (!spreadsheet.getSheetByName(name)) {
      throw new Error(`Sheet not found: ${name}`);
    }

    console.log(`${name}: OK`);
  }

  console.log("KITCONNECT database connection successful!");
}
