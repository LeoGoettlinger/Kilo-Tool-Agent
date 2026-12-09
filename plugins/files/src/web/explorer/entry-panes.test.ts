import { describe, expect, it } from "vitest";

import { FILE_OBJECT_TYPE, FILES_PANE_KIND } from "../../contracts/panes.js";
import { isAtOrUnder, movedPath, panesUnder, renamedPanes } from "./entry-panes.js";

const file = (id: string, path: string) => ({
	id,
	object: { type: FILE_OBJECT_TYPE, id: path },
	metadata: {},
});
/** A file pane from before panes carried objects: only origin's metadata names its file. */
const legacyFile = (
	id: string,
	workspaceDirectory: string,
	relativePath: string,
	kind: string = FILES_PANE_KIND,
) => ({ id, kind, metadata: { workspaceDirectory, relativePath } });
const chat = { id: "chat", metadata: {} };

describe("isAtOrUnder", () => {
	it("matches the entry itself and what is inside it, not a sibling sharing its prefix", () => {
		expect(isAtOrUnder("/app/lib", "/app/lib")).toBe(true);
		expect(isAtOrUnder("/app/lib/a.ts", "/app/lib")).toBe(true);
		expect(isAtOrUnder("/app/library.ts", "/app/lib")).toBe(false);
		expect(isAtOrUnder("/app", "/app/lib")).toBe(false);
	});

	it("follows Windows separators", () => {
		expect(isAtOrUnder("C:\\app\\lib\\a.ts", "C:\\app\\lib")).toBe(true);
		expect(isAtOrUnder("C:\\app\\library.ts", "C:\\app\\lib")).toBe(false);
	});

	it("matches a Windows path written with the other separator or another letter case", () => {
		expect(isAtOrUnder("C:/app/lib/a.ts", "C:\\app\\lib")).toBe(true);
		expect(isAtOrUnder("c:\\App\\LIB\\a.ts", "C:\\app\\lib")).toBe(true);
		expect(isAtOrUnder("c:/app/Library.ts", "C:\\app\\lib")).toBe(false);
	});

	it("matches only absolute paths", () => {
		expect(isAtOrUnder("lib/a.ts", "/app/lib")).toBe(false);
	});
});

describe("movedPath", () => {
	it("maps the entry and what is inside it to the new location; null for anything else", () => {
		expect(movedPath("/app/lib", "/app/lib", "/app/core")).toBe("/app/core");
		expect(movedPath("/app/lib/x/a.ts", "/app/lib", "/app/core")).toBe("/app/core/x/a.ts");
		expect(movedPath("/app/library.ts", "/app/lib", "/app/core")).toBeNull();
	});
});

describe("renamedPanes", () => {
	it("points a pane showing the renamed file at its new path and name", () => {
		expect(
			renamedPanes(
				[file("a", "/app/src/a.ts"), file("b", "/app/src/b.ts")],
				"/app/src/a.ts",
				"/app/src/c.ts",
			),
		).toEqual([
			{ paneId: "a", object: { type: FILE_OBJECT_TYPE, id: "/app/src/c.ts" }, title: "c.ts" },
		]);
	});

	it("moves panes showing files inside a renamed folder, keeping their names", () => {
		expect(
			renamedPanes(
				[file("a", "/app/src/lib/a.ts"), file("b", "/app/src/library.ts"), chat],
				"/app/src/lib",
				"/app/src/core",
			),
		).toEqual([{ paneId: "a", object: { type: FILE_OBJECT_TYPE, id: "/app/src/core/a.ts" } }]);
	});

	it("follows Windows separators", () => {
		expect(
			renamedPanes([file("a", "C:\\app\\lib\\a.ts")], "C:\\app\\lib", "C:\\app\\core"),
		).toEqual([{ paneId: "a", object: { type: FILE_OBJECT_TYPE, id: "C:\\app\\core\\a.ts" } }]);
	});

	it("renames a pane whose path is written differently from the entry", () => {
		expect(
			renamedPanes(
				[file("a", "c:/App/lib/a.ts"), file("b", "C:/app/LIB")],
				"C:\\app\\lib",
				"C:\\app\\core",
			),
		).toEqual([
			{ paneId: "a", object: { type: FILE_OBJECT_TYPE, id: "C:\\app\\core\\a.ts" } },
			{ paneId: "b", object: { type: FILE_OBJECT_TYPE, id: "C:\\app\\core" }, title: "core" },
		]);
	});

	it("moves a pane that names its file only in origin's metadata onto the renamed object", () => {
		expect(
			renamedPanes(
				[legacyFile("a", "/app", "src/a.ts"), legacyFile("b", "/app", "src/lib/b.ts")],
				"/app/src/a.ts",
				"/app/src/c.ts",
			),
		).toEqual([
			{ paneId: "a", object: { type: FILE_OBJECT_TYPE, id: "/app/src/c.ts" }, title: "c.ts" },
		]);
	});
});

describe("panesUnder", () => {
	it("lists the panes showing a trashed file or a file inside a trashed folder", () => {
		expect(
			panesUnder(
				[file("a", "/app/lib/a.ts"), file("b", "/app/library.ts"), file("c", "/app/lib"), chat],
				"/app/lib",
			),
		).toEqual(["a", "c"]);
	});

	it("lists a Files pane that names its file only in origin's metadata, not another kind's", () => {
		expect(
			panesUnder(
				[
					legacyFile("a", "/app", "lib/a.ts"),
					legacyFile("b", "/app", "library.ts"),
					legacyFile("other", "/app", "lib/a.ts", "acme.notes/notes"),
				],
				"/app/lib",
			),
		).toEqual(["a"]);
	});
});
