import { describe, expect, it, vi } from "vitest";

import { OpenDocuments, type OpenDocument } from "./open-documents.js";

function document(path: string, overrides: Partial<OpenDocument> = {}): OpenDocument {
	return {
		path: () => path,
		dirty: () => false,
		saving: () => false,
		relocate: () => undefined,
		confirmClose: async () => false,
		...overrides,
	};
}

const pane = (id: string) => ({
	id,
	kind: "kilo.files/files",
	title: id,
	metadata: {},
	ordinal: 1,
});

describe("OpenDocuments", () => {
	it("lets a pane close at once unless its document is dirty, then asks it", async () => {
		const documents = new OpenDocuments();
		const confirmClose = vi.fn(async () => false);
		documents.register("s1", "clean", document("/ws/a.ts"));
		documents.register("s1", "dirty", document("/ws/b.ts", { dirty: () => true, confirmClose }));

		await expect(documents.canClose({ workSessionId: "s1", pane: pane("clean") })).resolves.toBe(
			true,
		);
		await expect(documents.canClose({ workSessionId: "s1", pane: pane("none") })).resolves.toBe(
			true,
		);
		await expect(documents.canClose({ workSessionId: "s1", pane: pane("dirty") })).resolves.toBe(
			false,
		);
		expect(confirmClose).toHaveBeenCalledTimes(1);
	});

	it("finds a session's documents at or inside an entry, and which of them are dirty", () => {
		const documents = new OpenDocuments();
		const inLib = document("/ws/lib/a.ts", { dirty: () => true });
		const lib = document("/ws/lib", { saving: () => true });
		documents.register("s1", "p1", inLib);
		documents.register("s1", "p2", lib);
		documents.register("s1", "p3", document("/ws/library.ts", { dirty: () => true }));
		documents.register("s2", "p4", document("/ws/lib/b.ts", { dirty: () => true }));

		expect(documents.under("s1", "/ws/lib")).toEqual([inLib, lib]);
		expect(documents.unsavedUnder("s1", "/ws/lib")).toBe(1);
		expect(documents.savingUnder("s1", "/ws/lib")).toBe(true);
		expect(documents.savingUnder("s1", "/ws/library.ts")).toBe(false);
	});

	it("counts panes shown in other windows by what they last reported, and its own by their documents", () => {
		const shared = {
			getState: () => ({
				documents: [
					{
						windowId: "pop",
						workSessionId: "s1",
						paneId: "p2",
						path: "/ws/lib/b.ts",
						dirty: true,
						saving: true,
					},
					// Reported before this window took the pane over: its live document wins.
					{
						windowId: "pop",
						workSessionId: "s1",
						paneId: "p1",
						path: "/ws/lib/a.ts",
						dirty: true,
						saving: false,
					},
					{
						windowId: "pop",
						workSessionId: "s2",
						paneId: "p3",
						path: "/ws/lib/c.ts",
						dirty: true,
						saving: false,
					},
				],
			}),
		};
		const documents = new OpenDocuments(() => shared as never);
		documents.register("s1", "p1", document("/ws/lib/a.ts"));

		expect(documents.unsavedUnder("s1", "/ws/lib")).toBe(1);
		expect(documents.savingUnder("s1", "/ws/lib")).toBe(true);
	});

	it("moves its documents at or inside a renamed entry", () => {
		const documents = new OpenDocuments();
		const relocated: string[] = [];
		const relocate = (path: string) => void relocated.push(path);
		documents.register("s1", "p1", document("/ws/lib/a.ts", { relocate }));
		documents.register("s1", "p2", document("/ws/library.ts", { relocate }));
		documents.register("s2", "p3", document("/ws/lib/b.ts", { relocate }));

		documents.follow({ workSessionId: "s1", from: "/ws/lib", to: "/ws/core" });

		expect(relocated).toEqual(["/ws/core/a.ts"]);
	});

	it("forgets a document once unregistered, but not one registered again since", () => {
		const documents = new OpenDocuments();
		const first = document("/ws/a.ts");
		const second = document("/ws/a.ts");
		const unregisterFirst = documents.register("s1", "p1", first);
		documents.register("s1", "p1", second);
		unregisterFirst();

		expect(documents.under("s1", "/ws/a.ts")).toEqual([second]);
	});
});
