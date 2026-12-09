import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import type { ServerConnection } from "../../contracts";
import { createKiloAccountClient } from "./kilo-client";
import { ManagedRateLimited, ManagedSignOutFailed } from "./managed-errors";

interface Failure {
	readonly status: number;
	readonly body: unknown;
	readonly headers?: Record<string, string>;
}

interface Failures {
	readonly authorize?: Failure;
	readonly signOut?: Failure;
}

interface Seen {
	readonly method: string;
	readonly url: string;
	readonly authorization: string | undefined;
	readonly body: unknown;
}

let server: Server | undefined;

async function listen(
	seen: Seen[],
	authorizeBody: unknown,
	failures: Failures = {},
): Promise<ServerConnection> {
	server = createServer(async (request: IncomingMessage, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const text = Buffer.concat(chunks).toString("utf8");
		seen.push({
			method: request.method ?? "",
			url: request.url ?? "",
			authorization: request.headers.authorization,
			body: text === "" ? undefined : JSON.parse(text),
		});
		response.setHeader("content-type", "application/json");
		const path = (request.url ?? "").split("?")[0] ?? "";
		const failure =
			path === "/provider/kilo/oauth/authorize"
				? failures.authorize
				: path.startsWith("/auth/")
					? failures.signOut
					: undefined;
		if (failure) {
			response.statusCode = failure.status;
			for (const [key, value] of Object.entries(failure.headers ?? {}))
				response.setHeader(key, value);
			response.end(JSON.stringify(failure.body));
		} else if (path === "/provider/kilo/oauth/authorize")
			response.end(JSON.stringify(authorizeBody));
		else if (path === "/provider/kilo/oauth/callback") response.end("true");
		else if (path === "/provider/kilo/oauth" && request.method === "DELETE") response.end("true");
		else if (path.startsWith("/auth/") && request.method === "DELETE") response.end("true");
		else {
			response.statusCode = 404;
			response.end(JSON.stringify({ message: "not found" }));
		}
	});
	await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
	const address = server.address() as AddressInfo;
	return {
		baseUrl: `http://127.0.0.1:${address.port}`,
		username: "kilo",
		password: "server-password",
		version: "7.8.40",
		globalDirectory: "/home",
		gatewayOrigin: "https://api.kilo.ai",
	};
}

afterEach(() => {
	server?.close();
	server = undefined;
});

describe("the Kilo account client's managed attempt bridge", () => {
	it("returns no attempt id when the server does not send one", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(seen, {
				url: "https://app.kilo.ai/device",
				method: "auto",
				instructions: "code: ABCD-1234",
			}),
		);

		await expect(client.authorize()).resolves.toEqual({
			url: "https://app.kilo.ai/device",
			instructions: "code: ABCD-1234",
		});
	});

	it("returns the attempt id the server sends and ignores a non-string one", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(seen, {
				url: "https://app.kilo.ai/device",
				method: "auto",
				instructions: "",
				attemptID: "attempt-1",
			}),
		);
		await expect(client.authorize()).resolves.toMatchObject({ attemptID: "attempt-1" });

		const other = createKiloAccountClient(
			await listen([], {
				url: "https://app.kilo.ai/device",
				method: "auto",
				instructions: "",
				attemptID: 7,
			}),
		);
		await expect(other.authorize()).resolves.not.toHaveProperty("attemptID");
	});

	it("echoes the attempt id in the callback body and never in a legacy callback", async () => {
		const seen: Seen[] = [];
		const connection = await listen(seen, {
			url: "https://app.kilo.ai/device",
			method: "auto",
			instructions: "",
			attemptID: "attempt-2",
		});
		const client = createKiloAccountClient(connection);
		const { attemptID } = await client.authorize();
		await client.callback(new AbortController().signal, attemptID);
		await client.callback(new AbortController().signal);

		const callbacks = seen.filter((entry) => entry.url.startsWith("/provider/kilo/oauth/callback"));
		expect(callbacks).toHaveLength(2);
		expect(callbacks[0]?.body).toEqual({ method: 0, attemptID: "attempt-2" });
		expect(callbacks[1]?.body).toEqual({ method: 0 });
		expect(callbacks.every((entry) => entry.authorization?.startsWith("Basic "))).toBe(true);
	});

	it("cancels a managed attempt with DELETE and the attempt id", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(await listen(seen, {}));

		await client.cancel("attempt-3");

		expect(seen).toContainEqual(
			expect.objectContaining({
				method: "DELETE",
				url: "/provider/kilo/oauth?attemptID=attempt-3",
				authorization: expect.stringMatching(/^Basic /),
			}),
		);
	});

	it("reports a failed cancel instead of pretending the attempt ended", async () => {
		const seen: Seen[] = [];
		const connection = await listen(seen, {});
		const client = createKiloAccountClient({ ...connection, baseUrl: "http://127.0.0.1:1" });

		await expect(client.cancel("attempt-4")).rejects.toThrow();
	});

	it("turns a managed rate limit into a bounded retry interval", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(
				seen,
				{},
				{ authorize: { status: 409, body: { error: "rate_limited", retryAfterSeconds: 10_000 } } },
			),
		);

		const failure = await client.authorize().catch((error: unknown) => error);

		expect(failure).toBeInstanceOf(ManagedRateLimited);
		expect((failure as ManagedRateLimited).retryAfterSeconds).toBe(600);
	});

	it("reads the managed retry interval from a Retry-After header", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(
				seen,
				{},
				{
					authorize: {
						status: 429,
						body: { error: "rate_limited" },
						headers: { "retry-after": "42" },
					},
				},
			),
		);

		const failure = (await client
			.authorize()
			.catch((error: unknown) => error)) as ManagedRateLimited;

		expect(failure).toBeInstanceOf(ManagedRateLimited);
		expect(failure.retryAfterSeconds).toBe(42);
	});

	it("reads the main BadRequest envelope's rate limit", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(
				seen,
				{},
				{
					authorize: {
						status: 429,
						body: { name: "BadRequest", data: { reason: "rate_limited", retryAfterSeconds: 42 } },
					},
				},
			),
		);

		const failure = (await client
			.authorize()
			.catch((error: unknown) => error)) as ManagedRateLimited;

		expect(failure).toBeInstanceOf(ManagedRateLimited);
		expect(failure.retryAfterSeconds).toBe(42);
	});

	it("leaves a legacy rate limit as the generic failure", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(seen, {}, { authorize: { status: 429, body: { message: "slow down" } } }),
		);

		await expect(client.authorize()).rejects.not.toBeInstanceOf(ManagedRateLimited);

		const other = createKiloAccountClient(
			await listen(
				seen,
				{},
				{
					authorize: { status: 429, body: { name: "BadRequest", data: { reason: "unavailable" } } },
				},
			),
		);
		await expect(other.authorize()).rejects.not.toBeInstanceOf(ManagedRateLimited);
	});

	it("reports a managed sign-out that did not finish", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(seen, {}, { signOut: { status: 409, body: { error: "revocation_pending" } } }),
		);

		const failure = await client.signOut().catch((error: unknown) => error);

		expect(failure).toBeInstanceOf(ManagedSignOutFailed);
		expect((failure as ManagedSignOutFailed).reason).toBe("revocation_pending");
	});

	it("keeps a legacy sign-out failure generic", async () => {
		const seen: Seen[] = [];
		const client = createKiloAccountClient(
			await listen(seen, {}, { signOut: { status: 500, body: { message: "server failed" } } }),
		);

		await expect(client.signOut()).rejects.not.toBeInstanceOf(ManagedSignOutFailed);
	});
});
