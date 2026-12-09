import { describe, expect, it } from "vitest";

import { HfClient } from "./HfClient";

const SHA = "a".repeat(40);

describe("HfClient", () => {
	it("bounds concurrent in-flight Hugging Face requests", async () => {
		let inFlight = 0;
		let peak = 0;
		let released = 0;
		const releases: (() => void)[] = [];
		const fetch: typeof globalThis.fetch = async () => {
			inFlight += 1;
			peak = Math.max(peak, inFlight);
			await new Promise<void>((resolve) => releases.push(resolve));
			inFlight -= 1;
			return new Response(JSON.stringify({ sha: SHA }));
		};
		const client = new HfClient({ fetch, maxConcurrent: 2 });

		const pending = Promise.all([
			client.resolveRevision("org/a", "main"),
			client.resolveRevision("org/b", "main"),
			client.resolveRevision("org/c", "main"),
			client.resolveRevision("org/d", "main"),
		]);

		while (released < 4) {
			await Promise.resolve();
			const next = releases.shift();
			if (next) {
				released += 1;
				next();
			}
		}
		await expect(pending).resolves.toEqual([SHA, SHA, SHA, SHA]);
		expect(peak).toBe(2);
	});

	it("aborts stalled requests on timeout and evicts the failed cache entry", async () => {
		let attempts = 0;
		const fetch: typeof globalThis.fetch = async (_input, init) => {
			attempts += 1;
			if (attempts === 1) {
				return new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
						once: true,
					});
				});
			}
			return new Response(JSON.stringify({ sha: SHA }));
		};
		const client = new HfClient({ fetch, requestTimeoutMs: 20 });

		await expect(client.resolveRevision("org/a", "main")).rejects.toThrow();
		await expect(client.resolveRevision("org/a", "main")).resolves.toBe(SHA);
		expect(attempts).toBe(2);
	});
});
