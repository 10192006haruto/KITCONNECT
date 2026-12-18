const discordApi = "https://discord.com/api/v10";
const snowflake = "[0-9]{17,20}";
const channel = `/channels/${snowflake}`;
const channelMessages = `${channel}/messages`;
const allowedPaths = {
	GET: [
		/^\/users\/@me$/,
		new RegExp(`^${channel}$`),
		new RegExp(`^${channelMessages}\\?limit=(100|[1-9][0-9]?)(?:&before=${snowflake})?$`),
		new RegExp(`^/guilds/${snowflake}/members/${snowflake}$`),
	],
	POST: [new RegExp(`^${channelMessages}(?:/${snowflake}/threads)?$`)],
	PUT: [new RegExp(`^${channel}/thread-members/${snowflake}$`)],
};

type DiscordRequest = {
	method: keyof typeof allowedPaths;
	path: string;
	payload?: object;
};

export async function handleDiscordRequest(request: Request, env: { GAS_TO_WORKER_SECRET?: string; WORKER_GAS_SHARED_SECRET?: string; DISCORD_BOT_TOKEN?: string }): Promise<Response> {
	if (request.method !== "POST") {
		return Response.json({ error: "method_not_allowed" }, { status: 405, headers: { Allow: "POST" } });
	}
	const secret = env.GAS_TO_WORKER_SECRET || env.WORKER_GAS_SHARED_SECRET;
	if (!secret || !env.DISCORD_BOT_TOKEN) {
		return Response.json({ error: "worker_not_configured" }, { status: 503 });
	}
	if (!isAuthorized(request, secret)) {
		return Response.json({ error: "unauthorized" }, { status: 401 });
	}

	let operation: unknown;
	try {
		operation = await request.json();
	} catch {
		return Response.json({ error: "invalid_json" }, { status: 400 });
	}
	if (!isDiscordRequest(operation)) {
		return Response.json({ error: "invalid_discord_request" }, { status: 400 });
	}

	try {
		const { method, path, payload } = operation;
		const headers = new Headers({
			Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
			"User-Agent": "DiscordBot (https://github.com/10192006haruto/KITCONNECT, 0.1.0)",
		});
		if (payload !== undefined) {
			headers.set("Content-Type", "application/json");
		}
		const upstream = await fetch(`${discordApi}${path}`, {
			method,
			headers,
			body: payload === undefined ? undefined : JSON.stringify(payload),
			redirect: "manual",
			cache: "no-store",
			signal: AbortSignal.timeout(15_000),
		});
		let data: unknown = null;
		if (upstream.status !== 204) {
			try {
				data = await upstream.json();
			} catch (error) {
				if (upstream.ok) throw error;
			}
		}
		const code = data && typeof data === "object" && "code" in data && typeof data.code === "number" ? data.code : null;
		return Response.json(
			{ status: upstream.status, data: upstream.ok ? data : null, code, ray: upstream.headers.get("cf-ray") },
			{ headers: { "Cache-Control": "no-store" } },
		);
	} catch {
		return Response.json({ error: "discord_request_failed" }, { status: 502 });
	}
}

function isAuthorized(request: Request, secret: string): boolean {
	const encoder = new TextEncoder();
	const expected = encoder.encode(`Bearer ${secret}`);
	const actual = encoder.encode(request.headers.get("Authorization") ?? "");
	return actual.length === expected.length && crypto.subtle.timingSafeEqual(actual, expected);
}

function isDiscordRequest(value: unknown): value is DiscordRequest {
	if (!value || typeof value !== "object" || !("method" in value) || !("path" in value)) {
		return false;
	}
	const { method, path } = value;
	if ((method !== "GET" && method !== "POST" && method !== "PUT") || typeof path !== "string" || /\s/.test(path)) {
		return false;
	}
	const payload = "payload" in value ? value.payload : undefined;
	const validPayload = method === "POST"
		? payload !== null && typeof payload === "object" && !Array.isArray(payload)
		: payload === undefined;
	return validPayload && allowedPaths[method].some((pattern) => pattern.test(path));
}
