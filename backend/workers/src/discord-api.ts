
interface DiscordApiEnv {
  DISCORD_BOT_TOKEN?: string;
  DISCORD_IDEA_CHANNEL_ID?: string;
  GAS_TO_WORKER_SECRET?: string;
  WORKER_GAS_SHARED_SECRET?: string;
}

export async function checkDiscordApi(
  request: Request,
  env: DiscordApiEnv,
  mode: "health" | "messages" = "health",
): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET" },
    });
  }

  const secret = env.GAS_TO_WORKER_SECRET || env.WORKER_GAS_SHARED_SECRET;
  const token = env.DISCORD_BOT_TOKEN;
  const channelId = env.DISCORD_IDEA_CHANNEL_ID;

  if (
    !secret ||
    !/^[0-9a-f]{64}$/.test(secret) ||
    !token ||
    !channelId ||
    !/^\d{17,20}$/.test(channelId)
  ) {
    return new Response("Configuration Error", { status: 500 });
  }

  // GASからの認証情報を確認する
  const authorization = request.headers.get("Authorization");
  const suppliedSecret = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  const encoder = new TextEncoder();

  if (
    !/^[0-9a-f]{64}$/.test(suppliedSecret) ||
    !crypto.subtle.timingSafeEqual(
      encoder.encode(suppliedSecret),
      encoder.encode(secret),
    )
  ) {
    return new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(request.url);

  const limit = mode === "health"
    ? "1"
    : url.searchParams.get("limit") ?? "100";

  const before = mode === "messages"
    ? url.searchParams.get("before")
    : null;

  if (
    !/^\d{1,3}$/.test(limit) ||
    Number(limit) < 1 ||
    Number(limit) > 100 ||
    (before !== null && !/^\d{17,20}$/.test(before))
  ) {
    return new Response("Invalid parameters", { status: 400 });
  }

  const discordUrl = new URL(
    `https://discord.com/api/v10/channels/${channelId}/messages`,
  );

  discordUrl.searchParams.set("limit", limit);

  if (before !== null) {
    discordUrl.searchParams.set("before", before);
  }

  try {
    const response = await fetch(
      discordUrl.toString(),
      {
        method: "GET",
        headers: {
          Authorization: `Bot ${token}`,
          "User-Agent":
            "DiscordBot (https://github.com/10192006haruto/KITCONNECT, 0.1.0)",
        },
        redirect: "manual",
      },
    );

    const data = await response.json().catch(() => null);

    const discordCode =
      data && typeof data === "object" && "code" in data
        ? data.code
        : null;

    const success = response.ok && Array.isArray(data);

    if (mode === "messages" && response.ok && Array.isArray(data)) {
      const messages = data.map((message) => ({
        id: message.id,
        author: {
          id: message.author.id,
          bot: message.author.bot,
          system: message.author.system,
        },
        content: message.content,
        type: message.type,
        webhook_id: message.webhook_id,
        timestamp: message.timestamp,
      }));

      return Response.json(messages, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    return Response.json(
      {
        success,
        discord_status: response.status,
        discord_code: discordCode,
        message_count: success ? data.length : null,
      },
      {
        status: success ? 200 : 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return Response.json(
      { success: false, error: "Discord API request failed" },
      { status: 502 },
    );
  }
}
