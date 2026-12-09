import { createKiloClient as createV1Client } from "@kilocode/sdk/client";
import { createKiloClient as createV2Client } from "@kilocode/sdk/v2/client";
import { afterEach, describe, expect, it, vi } from "vitest";

// Guards the pnpm patch to `@kilocode/sdk`'s generated SSE reader
// (patches/@kilocode__sdk@7.8.40.patch): the stock reader re-normalized and
// re-split the whole pending buffer on every chunk, so one large
// `/global/event` frame went quadratic and ran the renderer out of memory.

interface Served {
	cancelled: boolean;
}

/** Serves `chunks` one read at a time, so a reader that stops early leaves the rest unsent. */
function streamOf(chunks: readonly string[], served: Served): typeof fetch {
	return async () => {
		const encoder = new TextEncoder();
		let next = 0;
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (next < chunks.length) controller.enqueue(encoder.encode(chunks[next++]));
				else controller.close();
			},
			cancel() {
				served.cancelled = true;
			},
		});
		return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
	};
}

// The v1 reader ignores the client's `fetch` option, so the stream is served
// through the global one.
const clients = [
	["v1", () => createV1Client({ baseUrl: "http://kilo.test" })],
	["v2", () => createV2Client({ baseUrl: "http://kilo.test" })],
] as const;

afterEach(() => {
	vi.unstubAllGlobals();
});

/** What both SDK versions' clients share for the global stream. */
interface GlobalEventClient {
	global: { event(options: never): Promise<{ stream: unknown }> };
}

async function collect(
	create: () => GlobalEventClient,
	chunks: readonly string[],
	errors: unknown[] = [],
	served: Served = { cancelled: false },
): Promise<unknown[]> {
	vi.stubGlobal("fetch", streamOf(chunks, served));
	const client = create();
	const { stream } = await client.global.event({
		sseMaxRetryAttempts: 1,
		onSseError: (error: unknown) => errors.push(error),
	} as never);
	const events: unknown[] = [];
	for await (const event of stream as AsyncIterable<unknown>) events.push(event);
	return events;
}

const frame = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;

function splitEvery(text: string, size: number): string[] {
	const chunks: string[] = [];
	for (let at = 0; at < text.length; at += size) chunks.push(text.slice(at, at + size));
	return chunks;
}

describe.each(clients)("@kilocode/sdk %s SSE reader", (_name, create) => {
	it("reassembles a frame split across many chunks", async () => {
		const payload = { type: "big", text: "x".repeat(10_000) };
		const events = await collect(create, splitEvery(frame(payload) + frame({ type: "next" }), 7));
		expect(events).toEqual([payload, { type: "next" }]);
	});

	it("finds a frame boundary split between two chunks", async () => {
		const events = await collect(create, ['data: {"n":1}\n', '\ndata: {"n":2}\n\n']);
		expect(events).toEqual([{ n: 1 }, { n: 2 }]);
	});

	it("normalizes CRLF and CR line endings, including a CRLF split between chunks", async () => {
		const events = await collect(create, [
			'data: {"n":\r',
			"\ndata: 1}\r\n\r\n",
			'data: {"n":2}\r\r',
			'data: {"n":3}\r\n\r\n',
		]);
		expect(events).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
	});

	it("parses a large frame in linear time", async () => {
		const payload = { type: "huge", text: "y".repeat(8 * 1024 * 1024) };
		const chunks = splitEvery(frame(payload), 1024);
		const started = performance.now();
		const events = await collect(create, chunks);
		const elapsed = performance.now() - started;
		expect(events).toEqual([payload]);
		// The quadratic reader takes minutes here; the linear one well under a second.
		expect(elapsed).toBeLessThan(5_000);
	});

	it("ends the stream on a runaway frame, so the consumer reconnects and resyncs", async () => {
		const runaway = `data: "${"z".repeat(40 * 1024 * 1024)}"\n\n`;
		const errors: unknown[] = [];
		const served = { cancelled: false };
		const events = await collect(
			create,
			[frame({ n: 1 }), ...splitEvery(runaway, 1024 * 1024), frame({ n: 2 })],
			errors,
			served,
		);
		expect(events).toEqual([{ n: 1 }]);
		expect(errors).toEqual([
			expect.objectContaining({ message: expect.stringMatching(/too large/) }),
		]);
		expect(served.cancelled).toBe(true);
	});
});
