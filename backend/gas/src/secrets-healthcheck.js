function secretsHealthCheck() {
  const properties = PropertiesService.getScriptProperties();

  const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
  const sharedSecret = properties.getProperty("INTERNAL_SHARED_SECRET");

  const checks = {
    "SPREADSHEET_ID": Boolean(spreadsheetId),

    "INTERNAL_SHARED_SECRET": Boolean(sharedSecret),

    "Shared secret format": /^[0-9a-f]{64}$/.test(sharedSecret || "")
  };

  for (const [name, passed] of Object.entries(checks)) {
    console.log(`${name}: ${passed ? "PASS" : "FAIL"}`);
  }

  if (!Object.values(checks).every(Boolean)) {
    throw new Error("Secrets configuration check failed.");
  }

  console.log("Secrets configuration check passed!");
}