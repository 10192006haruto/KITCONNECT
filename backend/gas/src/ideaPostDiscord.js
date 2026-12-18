function isIdeaCheckDiscordId(value) {
  return typeof value === "string" && /^\d{17,20}$/.test(value);
}

function fetchIdeaCheckBotId(worker) {
  const { id } = fetchIdeaCheckData("/users/@me", worker);
  if (!isIdeaCheckDiscordId(id)) {
    throw new Error("Discord API からBotのユーザーIDを取得できませんでした。");
  }
  return id;
}

function fetchNewIdeaCheckMessages(channelId, afterMessageId, worker) {
  return fetchIdeaCheckMessagePages(afterMessageId, (query) =>
    fetchIdeaCheckData(`/channels/${channelId}/messages${query}`, worker),
  );
}

function fetchIdeaCheckMessagePages(afterMessageId, fetchPage) {
  const pageSize = 100;
  const messages = [];
  let beforeQuery = "";

  while (true) {
    const page = fetchPage(`?limit=${pageSize}${beforeQuery}`);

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

function createIdeaCheckThread(ideaId, title, { channelId, worker }) {
  try {
    return fetchIdeaCheckData(
      `/channels/${channelId}/messages/${ideaId}/threads`,
      worker,
      { name: title },
    );
  } catch (error) {
    if (error.discordCode !== 160004) {
      throw error;
    }
    // A thread created from a message has the same Discord ID as that message.
    const thread = fetchIdeaCheckData(`/channels/${ideaId}`, worker);
    if (thread.parent_id !== channelId) {
      throw new Error(
        `投稿 ${ideaId} のスレッドの親チャンネルが一致しません。`,
      );
    }
    return thread;
  }
}

function postIdeaCheckMessage(
  channelId,
  ideaId,
  { worker, botId, messageHistory },
  payload,
  matches,
) {
  let history = messageHistory.get(channelId);
  if (!history) {
    history = {
      afterMessageId: ideaId,
      messages: fetchNewIdeaCheckMessages(channelId, ideaId, worker),
    };
    messageHistory.set(channelId, history);
  } else if (isIdeaCheckIdAfter(history.afterMessageId, ideaId)) {
    const older = fetchNewIdeaCheckMessages(channelId, ideaId, worker);
    const known = new Set(history.messages.map((message) => message.id));
    history.messages.push(...older.filter((message) => !known.has(message.id)));
    history.afterMessageId = ideaId;
  }
  const existing = history.messages.find(
    (message) => message.author?.id === botId && matches(message),
  );
  if (existing) {
    return existing;
  }
  const posted = fetchIdeaCheckData(`/channels/${channelId}/messages`, worker, {
    ...payload,
    enforce_nonce: true,
  });
  history.messages.push(posted);
  return posted;
}

function fetchIdeaCheckData(path, worker, payload) {
  const method = payload ? "POST" : "GET";
  const { status, data, code, ray } = requestDiscordWorker(
    worker,
    method,
    path,
    payload,
  );
  if (status < 200 || status >= 300) {
    const details = [code && `code ${code}`, ray && `cf-ray ${ray}`]
      .filter(Boolean)
      .join(", ");
    const error = new Error(
      `Discord API ${method} ${path} が HTTP ${status}${details ? ` (${details})` : ""} を返しました。`,
    );
    error.discordCode = code;
    throw error;
  }
  return data;
}
