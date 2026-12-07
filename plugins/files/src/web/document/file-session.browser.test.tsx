import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FileReadResult } from "../../contracts/models.js";
import type { ReadFile, WriteFile } from "../documents.js";
import { useFileSession } from "./file-session.js";

const text = (contents: string): FileReadResult => ({
	kind: "text",
	contents,
	revision: `rev:${contents}`,
	byteLength: contents.length,
	truncated: false,
});

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

async function openedSession(read: ReadFile, write: WriteFile) {
	const hook = renderHook(() => useFileSession({ read, write }));
	await act(() => hook.result.current.open({ workspaceDirectory: "/ws", relativePath: "a.ts" }));
	return hook;
}

describe("useFileSession's relocate", () => {
	it("moves the document to its new path, keeping the unsaved draft and revision", async () => {
		const read = vi.fn<ReadFile>(async () => text("original"));
		const write = vi.fn<WriteFile>(async () => ({ status: "saved" as const, revision: "rev:2" }));
		const { result } = await openedSession(read, write);
		act(() => result.current.setDraft("edited"));

		act(() => result.current.relocate({ workspaceDirectory: "/ws", relativePath: "lib/b.ts" }));

		expect(result.current).toMatchObject({
			selectedPath: "lib/b.ts",
			workspaceDirectory: "/ws",
			draft: "edited",
			revision: "rev:original",
			dirty: true,
		});
		await act(async () => {
			await result.current.save("edited");
		});
		expect(write).toHaveBeenCalledWith({
			workspaceDirectory: "/ws",
			relativePath: "lib/b.ts",
			contents: "edited",
			expectedRevision: "rev:original",
		});
		expect(read).toHaveBeenCalledTimes(1);
	});

	it("ignores an open of the old path that lands after the move", async () => {
		const reads = [deferred<FileReadResult>()];
		const read = vi.fn<ReadFile>(async () => text("original"));
		const write = vi.fn<WriteFile>();
		const { result } = await openedSession(read, write);
		act(() => result.current.setDraft("edited"));
		read.mockImplementationOnce(() => reads[0]!.promise);
		let reopened!: Promise<unknown>;
		act(() => {
			reopened = result.current.open({ workspaceDirectory: "/ws", relativePath: "a.ts" });
		});

		act(() => result.current.relocate({ workspaceDirectory: "/ws", relativePath: "b.ts" }));
		reads[0]!.resolve(text("stale"));

		await act(async () => {
			await expect(reopened).resolves.toBe("superseded");
		});
		await waitFor(() =>
			expect(result.current).toMatchObject({
				selectedPath: "b.ts",
				draft: "edited",
				loading: false,
			}),
		);
	});
});
