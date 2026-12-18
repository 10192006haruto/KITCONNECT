function readDiscordWorkerConfig(properties) {
  const url =
    properties.getProperty("DISCORD_WORKER_BASE_URL")?.trim() ||
    properties.getProperty("DISCORD_WORKER_URL")?.trim();
  if (!url || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/?$/i.test(url)) {
    throw new Error(
      "DISCORD_WORKER_BASE_URL にWorkerのHTTPSベースURLを設定してください。",
    );
  }
  const secret =
    properties.getProperty("GAS_TO_WORKER_SECRET")?.trim() ||
    properties.getProperty("WORKER_GAS_SHARED_SECRET")?.trim();
  if (!secret) {
    throw new Error(
      "GAS_TO_WORKER_SECRET にWorkerの WORKER_GAS_SHARED_SECRET と同じ値を設定してください。",
    );
  }
  return { endpoint: `${url.replace(/\/$/, "")}/internal/discord`, secret };
}

function requestDiscordWorker(worker, method, path, payload) {
  const response = fetchDiscordWorkerResponse(worker, "", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ method, path, payload }),
  });
  const status = response.getResponseCode();
  if (status !== 200) {
    throw new Error(`Discord連携Workerが HTTP ${status} を返しました。`);
  }

  const result = readDiscordWorkerJson(response);
  if (
    !Number.isInteger(result?.status) ||
    result.status < 200 ||
    result.status > 599
  ) {
    throw new Error("Discord連携Workerのレスポンス形式が正しくありません。");
  }
  return result;
}

function fetchDiscordWorkerIdeaMessages(worker, query) {
  const response = fetchDiscordWorkerResponse(worker, `/idea-messages${query}`, {
    method: "get",
  });
  const status = response.getResponseCode();
  if (status !== 200) {
    if (status === 502) {
      const error = readDiscordWorkerJson(response);
      const { discord_status: discordStatus, discord_code: discordCode } = error ?? {};
      if (Number.isInteger(discordStatus)) {
        const details = Number.isInteger(discordCode) ? ` (code ${discordCode})` : "";
        throw new Error(`WorkerからDiscordへの投稿取得が HTTP ${discordStatus}${details} を返しました。`);
      }
    }
    throw new Error(`Discord投稿取得Workerが HTTP ${status} を返しました。`);
  }
  const messages = readDiscordWorkerJson(response);
  if (!Array.isArray(messages)) {
    throw new Error("Discord投稿取得Workerのレスポンス形式が正しくありません。");
  }
  return messages;
}

function fetchDiscordWorkerResponse(worker, suffix, options) {
  return UrlFetchApp.fetch(`${worker.endpoint}${suffix}`, {
    ...options,
    headers: { Authorization: `Bearer ${worker.secret}` },
    followRedirects: false,
    muteHttpExceptions: true,
  });
}

function readDiscordWorkerJson(response) {
  try {
    return JSON.parse(response.getContentText());
  } catch {
    throw new Error("Discord連携WorkerからJSONを取得できませんでした。");
  }
}
