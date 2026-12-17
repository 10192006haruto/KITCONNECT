function doPost(e) {
  try {
    const secret = PropertiesService
      .getScriptProperties()
      .getProperty("INTERNAL_SHARED_SECRET");

    if (!secret) {
      return receiverResponse(false, "CONFIG_ERROR");
    }

    const body = e?.postData?.contents;

    if (!body || body.length > 8192) {
      return receiverResponse(false, "INVALID_REQUEST");
    }

    const { timestamp, payload, signature } = JSON.parse(body);

    if (
      !Number.isSafeInteger(timestamp) ||
      typeof payload !== "string" ||
      typeof signature !== "string"
    ) {
      return receiverResponse(false, "INVALID_REQUEST");
    }

    // 5分以上ずれたリクエストを拒否
    if (Math.abs(Date.now() - timestamp) > 300000) {
      return receiverResponse(false, "EXPIRED_REQUEST");
    }

    const expected = receiverSign(
      `${timestamp}.${payload}`,
      secret
    );

    if (!receiverCompare(expected, signature)) {
      return receiverResponse(false, "INVALID_SIGNATURE");
    }

    const data = JSON.parse(payload);

    if (data?.action === "health_check") {
      console.log("Worker authentication: PASS");
      return receiverResponse(true, "OK");
    }

    const allowedActions = [
      "interest",
      "venue_required",
      "venue_not_required"
    ];

    if (!allowedActions.includes(data?.action)) {
      return receiverResponse(false, "UNSUPPORTED_ACTION");
    }

    const requiredIds = [
      "idea_id",
      "user_id",
      "guild_id",
      "interaction_id"
    ];

    for (const field of requiredIds) {
      if (
        typeof data[field] !== "string" ||
        !/^\d{17,20}$/.test(data[field])
      ) {
        return receiverResponse(false, "INVALID_ID");
      }
    }

    // 検証専用：業務処理やDBへの書き込みは行わない
    console.log(`Action received: ${data.action}`);
    console.log("Interaction data validation: PASS");

    return receiverResponse(true, "OK");
    
  } catch {
    return receiverResponse(false, "INVALID_REQUEST");
  }
}

function receiverSign(message, secret) {
  const bytes = Utilities.computeHmacSha256Signature(
    message,
    secret,
    Utilities.Charset.UTF_8
  );

  return bytes
    .map(byte => (byte & 255).toString(16).padStart(2, "0"))
    .join("");
}

function receiverCompare(a, b) {
  if (a.length !== b.length) {
    return false;
  }

  let diff = 0;

  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return diff === 0;
}

function receiverResponse(success, code) {
  return ContentService
    .createTextOutput(JSON.stringify({
      success,
      code
    }))
    .setMimeType(ContentService.MimeType.JSON);
}
