import { createExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;
const env = {
	DISCORD_PUBLIC_KEY: "",
	DISCORD_BOT_TOKEN: "test-bot-token",
	WORKER_GAS_SHARED_SECRET: "test-shared-secret",
};
const channelId = "1582692748551651358";
const messageId = "1582692748551651359";
const channel = `/channels/${channelId}`;
const messages = `${channel}/messages`;
const listMessages = `${messages}?limit=100&before=${messageId}`;

function send(operation: object, authorization = `Bearer ${env.WORKER_GAS_SHARED_SECRET}`) {
	return worker.fetch(
		new IncomingRequest("https://worker.example/internal/discord", {
			method: "POST",
			headers: { Authorization: authorization, "Content-Type": "application/json" },
			body: JSON.stringify(operation),
		}),
		env,
		createExecutionContext(),
	);
}

afterEach(() => vi.unstubAllGlobals());

describe("internal Discord requests", () => {
	it("requires service authentication before contacting Discord", async () => {
		const upstream = vi.fn();
		vi.stubGlobal("fetch", upstream);
		const result = await send({ method: "GET", path: listMessages }, "Bearer invalid-shared-key");
		expect(result.status).toBe(401);
		expect(upstream).not.toHaveBeenCalled();
	});

	it.each([
		{ method: "GET", path: "https://example.com" },
		{ method: "GET", path: `${channel}/messages?limit=101` },
		{ method: "DELETE", path: `${messages}/${messageId}` },
		{ method: "POST", path: messages, payload: [] },
	])("rejects operations outside the integration contract: $method $path", async (operation) => {
		const upstream = vi.fn();
		vi.stubGlobal("fetch", upstream);
		const result = await send(operation);
		expect(result.status).toBe(400);
		expect(upstream).not.toHaveBeenCalled();
	});

	it("fetches a page with the Worker's bot credential and returns the message JSON", async () => {
		const data = [{ id: messageId }];
		const upstream = vi.fn<typeof fetch>().mockResolvedValue(Response.json(data));
		vi.stubGlobal("fetch", upstream);
		const result = await send({ method: "GET", path: listMessages });
		expect(result.status).toBe(200);
		expect(await result.json()).toEqual({ status: 200, data, code: null, ray: null });
		expect(upstream).toHaveBeenCalledTimes(1);
		const [url, options] = upstream.mock.calls[0];
		const headers = new Headers(options?.headers);
		expect(url).toBe(`https://discord.com/api/v10${listMessages}`);
		expect(options).toMatchObject({ method: "GET", redirect: "manual", cache: "no-store" });
		expect(headers.get("Authorization")).toBe("Bot test-bot-token");
		expect(headers.get("User-Agent")).toMatch(/^DiscordBot \(/);
	});

	it.each([
		{ method: "POST", path: `${messages}/${messageId}/threads`, payload: { name: "Test idea" } },
		{ method: "POST", path: messages, payload: { content: "Test notice", nonce: "test", enforce_nonce: true } },
		{ method: "GET", path: channel },
		{ method: "GET", path: "/users/@me" },
		{ method: "GET", path: `/guilds/${channelId}/members/${messageId}` },
		{ method: "PUT", path: `${channel}/thread-members/${messageId}` },
	])("forwards the supported operation $method $path", async (operation) => {
		const status = operation.method === "PUT" ? 204 : 200;
		const body = status === 204 ? null : JSON.stringify({ id: messageId });
		const upstream = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status }));
		vi.stubGlobal("fetch", upstream);
		const result = await send(operation);
		expect(result.status).toBe(200);
		expect(await result.json()).toMatchObject({ status, data: body ? { id: messageId } : null });
		const [url, options] = upstream.mock.calls[0];
		expect(url).toBe(`https://discord.com/api/v10${operation.path}`);
		expect(options?.method).toBe(operation.method);
		expect(options?.body).toBe(operation.payload ? JSON.stringify(operation.payload) : undefined);
	});

	it("preserves Discord's error code and ray ID for GAS retry and diagnostics", async () => {
		vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(
			{ code: 160004, message: "A thread already exists" },
			{ status: 400, headers: { "cf-ray": "discord-ray" } },
		)));
		const result = await send({ method: "POST", path: `${messages}/${messageId}/threads`, payload: { name: "Test idea" } });
		expect(await result.json()).toEqual({ status: 400, data: null, code: 160004, ray: "discord-ray" });
	});

	it("returns a gateway failure when Discord cannot be reached", async () => {
		vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new Error("Network unavailable")));
		const result = await send({ method: "GET", path: listMessages });
		expect(result.status).toBe(502);
	});
});
