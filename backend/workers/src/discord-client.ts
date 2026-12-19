const discordApi = "https://discord.com/api/v10";

export interface DiscordApiResult {
  status: number;
  data: unknown;
  code: number | null;
  ray: string | null;
}

export async function requestDiscordApi(
  token: string,
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  payload?: object,
  signal: AbortSignal = AbortSignal.timeout(15_000),
): Promise<DiscordApiResult> {
  const headers = new Headers({
    Authorization: `Bot ${token}`,
    "User-Agent":
      "DiscordBot (https://github.com/10192006haruto/KITCONNECT, 0.1.0)",
  });

  if (payload !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const upstream = await fetch(`${discordApi}${path}`, {
    method,
    headers,
    body: payload === undefined
      ? undefined
      : JSON.stringify(payload),
    redirect: "manual",
    cache: "no-store",
    signal,
  });

  let data: unknown = null;

  if (upstream.status !== 204) {
    try {
      data = await upstream.json();
    } catch (error) {
      if (upstream.ok) throw error;
    }
  }

  const code =
    data &&
    typeof data === "object" &&
    "code" in data &&
    typeof data.code === "number"
      ? data.code
      : null;

  return {
    status: upstream.status,
    data: upstream.ok ? data : null,
    code,
    ray: upstream.headers.get("cf-ray"),
  };
}
