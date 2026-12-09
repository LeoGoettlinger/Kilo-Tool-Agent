import { describe, expect, it } from "vitest";

import {
	getBackgroundProcessLabel,
	getToolBashMetadataOutput,
	normalizeBashOutput,
	parseBashResult,
} from "./tool-ui-shared";

describe("parseBashResult", () => {
	it("reads stdout/stderr/exitCode objects and JSON strings", () => {
		expect(parseBashResult({ stdout: "ok", stderr: "warn", exitCode: 2 })).toEqual({
			stdout: "ok",
			stderr: "warn",
			exitCode: 2,
		});
		expect(parseBashResult(JSON.stringify({ stdout: "ok", exitCode: 0 }))).toEqual({
			stdout: "ok",
			stderr: undefined,
			exitCode: 0,
		});
	});

	it("treats OpenCode output/exit fields as stdout/exitCode", () => {
		expect(parseBashResult({ output: "hello\n", exit: 0 })).toEqual({
			stdout: "hello\n",
			stderr: undefined,
			exitCode: 0,
		});
	});

	it("keeps plain text as stdout", () => {
		expect(parseBashResult("plain")).toEqual({ stdout: "plain" });
	});
});

describe("normalizeBashOutput", () => {
	it("strips ANSI color and normalizes carriage returns", () => {
		const colored = `${String.fromCharCode(0x1b)}[32mpassing${String.fromCharCode(0x1b)}[0m\r\nnext`;
		expect(normalizeBashOutput(colored)).toBe("passing\nnext");
	});
});

describe("getToolBashMetadataOutput", () => {
	it("returns metadata.output for the matching tool call", () => {
		const parts = [
			{
				type: "tool",
				callID: "call-1",
				state: { metadata: { output: "chunk-one" } },
			},
			{
				type: "tool",
				callID: "call-2",
				state: { metadata: { output: "other" } },
			},
		];

		expect(getToolBashMetadataOutput(parts, "call-1")).toBe("chunk-one");
		expect(getToolBashMetadataOutput(parts, "missing")).toBeUndefined();
	});
});

describe("getBackgroundProcessLabel", () => {
	it("formats each background_process action with description, command, or id", () => {
		expect(
			getBackgroundProcessLabel({
				action: "start",
				command: "pnpm dev",
				description: "Dev server",
			}),
		).toEqual({ liveVerb: "Starting", doneVerb: "Started", object: "Dev server" });
		expect(getBackgroundProcessLabel({ action: "monitor", command: "pnpm test" })).toEqual({
			liveVerb: "Monitoring",
			doneVerb: "Monitored",
			object: "pnpm test",
		});
		expect(getBackgroundProcessLabel({ action: "list" })).toEqual({
			liveVerb: "Listing",
			doneVerb: "Listed",
			object: "background processes",
		});
		expect(getBackgroundProcessLabel({ action: "status", id: "bg-1" })).toEqual({
			liveVerb: "Checking",
			doneVerb: "Checked",
			object: "background process bg-1",
		});
		expect(getBackgroundProcessLabel({ action: "logs", id: "bg-1" })).toEqual({
			liveVerb: "Reading",
			doneVerb: "Read",
			object: "logs for bg-1",
		});
		expect(getBackgroundProcessLabel({ action: "stop", id: "bg-1" })).toEqual({
			liveVerb: "Stopping",
			doneVerb: "Stopped",
			object: "background process bg-1",
		});
		expect(getBackgroundProcessLabel({ action: "restart", id: "bg-1" })).toEqual({
			liveVerb: "Restarting",
			doneVerb: "Restarted",
			object: "background process bg-1",
		});
		expect(getBackgroundProcessLabel(undefined)).toEqual({
			liveVerb: "Running",
			doneVerb: "Ran",
			object: "background process",
		});
	});
});
