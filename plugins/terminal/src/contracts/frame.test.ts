import { describe, expect, it } from "vitest";

import { TERMINAL_PROTOCOL_VERSION } from "./session";
import { terminalFrameHostMessageSchema, terminalFramePingSchema } from "./frame";

describe("terminal frame wire contract", () => {
	it("validates versioned messages sent by the frame", () => {
		const ready = {
			type: "terminal:ready",
			protocolVersion: TERMINAL_PROTOCOL_VERSION,
		};
		expect(terminalFrameHostMessageSchema.safeParse(ready).success).toBe(true);
		expect(
			terminalFrameHostMessageSchema.safeParse({
				...ready,
				protocolVersion: TERMINAL_PROTOCOL_VERSION + 1,
			}).success,
		).toBe(false);
	});

	it("validates versioned readiness pings from the host", () => {
		expect(
			terminalFramePingSchema.safeParse({
				type: "terminal:ping",
				protocolVersion: TERMINAL_PROTOCOL_VERSION,
			}).success,
		).toBe(true);
		expect(
			terminalFramePingSchema.safeParse({
				type: "terminal:ping",
				protocolVersion: TERMINAL_PROTOCOL_VERSION + 1,
			}).success,
		).toBe(false);
	});
});
