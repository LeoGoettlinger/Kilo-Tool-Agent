import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import type { Pane } from "@kilo-desktop/plugin-work-sessions/contracts";

import { OpenFiles } from "../../contracts/index.js";
import type { FileReadResult, OpenFile } from "../../contracts/models.js";
import { FILE_OBJECT_TYPE } from "../../contracts/panes.js";
import {
	bootFilesHost,
	filesPane,
	openedFilePane,
	PaneHost,
	WORK_SESSION_ID,
	type FilesHost,
	type FilesHostOptions,
} from "../../test/files-host.js";
import type { DocumentMethods } from "../documents.js";

const documents = (overrides: Partial<DocumentMethods> = {}): Partial<DocumentMethods> => ({
	list: async () => ({ paths: ["src/", "src/index.ts", "README.md"], truncated: false }),
	gitStatus: async () => null,
	listExternalEditors: async () => ({ editors: ["vscode", "cursor"] }),
	openExternalEditor: async () => ({ opened: true }),
	rename: async ({ relativePath, newName }) => ({
		relativePath: [...relativePath.split("/").slice(0, -1), newName].join("/"),
	}),
	trash: async () => ({ trashed: true }),
	...overrides,
});

async function renderExplorer(
	overrides: Partial<DocumentMethods> = {},
	options: Omit<FilesHostOptions, "documents"> = {},
) {
	const host = await bootFilesHost({
		...options,
		documents: documents(overrides),
		panes: [filesPane("explorer"), ...(options.panes ?? [])],
		activePaneId: "explorer",
	});
	host.render(
		<div style={{ height: 600, width: 400, display: "flex" }}>
			<PaneHost host={host} paneId="explorer" />
		</div>,
	);
	return host;
}

function treeItem(path: string): HTMLElement | null {
	return (
		document
			.querySelector('[data-qa-id="files-tree"]')
			?.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`) ?? null
	);
}

function renameInput(): HTMLInputElement | null {
	return (
		document.querySelector('[data-qa-id="files-tree"]')?.shadowRoot?.querySelector("input") ?? null
	);
}

async function rightClick(path: string): Promise<void> {
	await vi.waitFor(() => expect(treeItem(path)).not.toBeNull());
	const row = treeItem(path)!;
	const { left, top } = row.getBoundingClientRect();
	row.dispatchEvent(
		new MouseEvent("contextmenu", {
			bubbles: true,
			composed: true,
			cancelable: true,
			button: 2,
			clientX: left + 10,
			clientY: top + 5,
		}),
	);
	await expect.element(page.getByTestId("files-context-menu")).toBeVisible();
}

const menuItem = (id: string) => page.getByTestId(`files-context-menu-${id}`);

const EDIT = "edited in the tab";
const REVISION = "a".repeat(64);

const text = (contents: string): FileReadResult => ({
	kind: "text",
	contents,
	revision: REVISION,
	byteLength: contents.length,
	truncated: false,
});

/** The explorer beside a pane showing a file, both rendered as the canvas would. */
async function renderWithFilePane(overrides: Partial<DocumentMethods>, filePane: Pane) {
	const host = await bootFilesHost({
		documents: documents(overrides),
		panes: [filesPane("explorer"), filePane],
		activePaneId: filePane.id,
	});
	host.render(
		<div style={{ height: 600, width: 400, display: "flex", flexDirection: "column" }}>
			<div style={{ height: 250, display: "flex" }}>
				<PaneHost host={host} paneId="explorer" />
			</div>
			<div style={{ height: 350, display: "flex" }}>
				<PaneHost host={host} paneId={filePane.id} />
			</div>
		</div>,
	);
	return host;
}

function diffsContentEditable(): HTMLElement | null {
	return (
		Array.from(document.querySelectorAll("diffs-container"))
			.map((element) =>
				element.shadowRoot?.querySelector<HTMLElement>('[data-content][contenteditable="true"]'),
			)
			.find((candidate) => candidate != null) ?? null
	);
}

/** Types into the file pane's editor until it shows Save (unsaved edits). */
async function makeDirty(): Promise<void> {
	await vi.waitFor(() => expect(diffsContentEditable()).not.toBeNull());
	await page.elementLocator(diffsContentEditable()!).click();
	await userEvent.keyboard(EDIT);
	await expect.element(page.getByTestId("files-save")).toBeVisible();
}

async function renameEntry(path: string, newName: string): Promise<void> {
	await rightClick(path);
	await menuItem("rename").click();
	await vi.waitFor(() => expect(renameInput()).not.toBeNull());
	await userEvent.fill(page.elementLocator(renameInput()!), newName);
	await userEvent.keyboard("{Enter}");
}

function shownItems(): string[] {
	return [
		...document.querySelectorAll<HTMLElement>(
			'[data-qa-id="files-context-menu"] [data-qa-id^="files-context-menu-"], [data-qa-id="files-context-menu"] [role="separator"]',
		),
	].map((element) =>
		element.getAttribute("role") === "separator"
			? "---"
			: element.getAttribute("data-qa-id")!.replace("files-context-menu-", ""),
	);
}

describe("the explorer's context menu", () => {
	it("offers a file's actions in groups, and opens it from Open", async () => {
		const host = await renderExplorer({}, { insertMention: () => undefined });

		await rightClick("README.md");
		await vi.waitFor(() =>
			expect(shownItems()).toEqual([
				"open",
				"open-with",
				"---",
				"add-to-chat",
				"---",
				"rename",
				"delete",
			]),
		);
		await menuItem("open").click();

		await vi.waitFor(() =>
			expect(host.openedObjects).toEqual([
				{
					workSessionId: WORK_SESSION_ID,
					ref: { type: FILE_OBJECT_TYPE, id: "/workspace/README.md" },
				},
			]),
		);
		await expect.element(page.getByTestId("files-context-menu")).not.toBeInTheDocument();
	});

	it("opens a file or a folder in a chosen editor", async () => {
		const openExternalEditor = vi.fn(async () => ({ opened: true as const }));
		await renderExplorer({ openExternalEditor });

		await rightClick("src/");
		await expect.element(menuItem("open")).toBeVisible();
		await menuItem("open-with").click();
		await expect.element(menuItem("open-with-vscode")).toHaveTextContent("VS Code");
		await menuItem("open-with-cursor").click();

		await vi.waitFor(() =>
			expect(openExternalEditor).toHaveBeenCalledWith({
				workspaceDirectory: "/workspace",
				relativePath: "src",
				editor: "cursor",
			}),
		);
	});

	it("adds a file or a folder to the work session's chat as a mention", async () => {
		const insertMention = vi.fn();
		await renderExplorer({}, { insertMention });

		await rightClick("README.md");
		await menuItem("add-to-chat").click();
		await rightClick("src/");
		await menuItem("add-to-chat").click();

		await vi.waitFor(() =>
			expect(insertMention.mock.calls.map(([input]) => input)).toEqual([
				{
					workSessionId: WORK_SESSION_ID,
					source: "kilo.files/files",
					id: "README.md",
					label: "README.md",
				},
				{ workSessionId: WORK_SESSION_ID, source: "kilo.files/files", id: "src/", label: "src" },
			]),
		);
	});

	it("toggles a folder from Open", async () => {
		await renderExplorer();

		await rightClick("src/");
		await menuItem("open").click();

		await vi.waitFor(() => expect(treeItem("src/index.ts")).not.toBeNull());
	});

	it("renames inline, moving the tab that shows the file, without opening it", async () => {
		const rename = vi.fn(documents().rename!);
		const host = await renderExplorer(
			{ rename },
			{ panes: [openedFilePane("readme", "/workspace/README.md")] },
		);

		await rightClick("README.md");
		await menuItem("rename").click();
		await vi.waitFor(() => expect(renameInput()).not.toBeNull());
		await userEvent.fill(page.elementLocator(renameInput()!), "GUIDE.md");
		await userEvent.keyboard("{Enter}");

		await vi.waitFor(() =>
			expect(rename).toHaveBeenCalledWith({
				workspaceDirectory: "/workspace",
				relativePath: "README.md",
				newName: "GUIDE.md",
			}),
		);
		await vi.waitFor(() =>
			expect(host.pane("readme")).toMatchObject({
				title: "GUIDE.md",
				object: { type: FILE_OBJECT_TYPE, id: "/workspace/GUIDE.md" },
			}),
		);
		expect(host.openedObjects).toEqual([]);
	});

	it("puts the name back when the rename fails", async () => {
		await renderExplorer({
			rename: async () => {
				throw new Error("Name taken");
			},
		});

		await rightClick("README.md");
		await menuItem("rename").click();
		await vi.waitFor(() => expect(renameInput()).not.toBeNull());
		await userEvent.fill(page.elementLocator(renameInput()!), "GUIDE.md");
		await userEvent.keyboard("{Enter}");

		await vi.waitFor(() => expect(treeItem("README.md")).not.toBeNull());
		expect(treeItem("GUIDE.md")).toBeNull();
	});

	it.each([
		["a name already taken", "src", '"src" already exists.'],
		["a name with a slash", "docs/README.md", 'Name cannot include "/".'],
	])("reports a rename the tree refuses itself (%s)", async (_case, newName, description) => {
		const rename = vi.fn(documents().rename!);
		const host = await renderExplorer({ rename });

		await renameEntry("README.md", newName);

		await vi.waitFor(() =>
			expect(host.toasts).toEqual([{ title: "Could not rename", description }]),
		);
		expect(rename).not.toHaveBeenCalled();
		expect(treeItem("README.md")).not.toBeNull();
	});

	describe("with a file open in a tab", () => {
		it("carries the tab's unsaved edits to the renamed file, saving them there", async () => {
			const read = vi.fn<DocumentMethods["read"]>(async () => text("# Readme\n"));
			const write = vi.fn<DocumentMethods["write"]>(async () => ({
				status: "saved" as const,
				revision: "b".repeat(64),
			}));
			const host = await renderWithFilePane(
				{ read, write },
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() =>
				expect(host.pane("readme")).toMatchObject({
					title: "GUIDE.md",
					object: { type: FILE_OBJECT_TYPE, id: "/workspace/GUIDE.md" },
				}),
			);
			await expect.element(page.getByTestId("files-save")).toBeVisible();
			expect(document.querySelector('[data-qa-id="files-unsaved-dialog"]')).toBeNull();
			await page.getByTestId("files-save").click();
			await vi.waitFor(() =>
				expect(write).toHaveBeenCalledWith(
					expect.objectContaining({
						workspaceDirectory: "/workspace",
						relativePath: "GUIDE.md",
						expectedRevision: REVISION,
					}),
				),
			);
			expect(write.mock.calls[0]?.[0].contents).toContain(EDIT);
			expect(read.mock.calls.map(([input]) => input.relativePath)).toEqual(["README.md"]);
		});

		it("carries unsaved edits of a file inside a renamed folder", async () => {
			const read = vi.fn<DocumentMethods["read"]>(async () => text("export {};\n"));
			const host = await renderWithFilePane(
				{ read },
				openedFilePane("index", "/workspace/src/index.ts"),
			);
			await makeDirty();

			await renameEntry("src/", "lib");

			await vi.waitFor(() =>
				expect(host.pane("index")).toMatchObject({
					title: "index.ts",
					object: { type: FILE_OBJECT_TYPE, id: "/workspace/lib/index.ts" },
				}),
			);
			await expect.element(page.getByTestId("files-save")).toBeVisible();
			expect(document.querySelector('[data-qa-id="files-unsaved-dialog"]')).toBeNull();
			expect(read).toHaveBeenCalledTimes(1);
		});

		it("opens the renamed file in a tab whose file was still loading", async () => {
			const pending: (() => void)[] = [];
			const read = vi.fn<DocumentMethods["read"]>(({ relativePath }) =>
				relativePath === "README.md"
					? new Promise((resolve) => pending.push(() => resolve(text("# old\n"))))
					: Promise.resolve(text("# Guide\n")),
			);
			const host = await renderWithFilePane(
				{ read },
				openedFilePane("readme", "/workspace/README.md"),
			);
			await vi.waitFor(() => expect(pending).toHaveLength(1));

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() => expect(host.pane("readme")?.object?.id).toBe("/workspace/GUIDE.md"));
			await vi.waitFor(() =>
				expect(read.mock.calls.map(([input]) => input.relativePath)).toEqual([
					"README.md",
					"GUIDE.md",
				]),
			);
			for (const finish of pending) finish();
			await vi.waitFor(() => expect(diffsContentEditable()?.textContent).toContain("# Guide"));
		});

		it("opens the renamed file in a tab whose file failed to load", async () => {
			const read = vi.fn<DocumentMethods["read"]>(async ({ relativePath }) => {
				if (relativePath === "README.md") throw new Error("Permission denied");
				return text("# Guide\n");
			});
			await renderWithFilePane({ read }, openedFilePane("readme", "/workspace/README.md"));
			await expect.element(page.getByText("Permission denied")).toBeVisible();

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() => expect(diffsContentEditable()?.textContent).toContain("# Guide"));
		});

		it("leaves the tab and its edits alone when the rename fails", async () => {
			const host = await renderWithFilePane(
				{
					read: async () => text("# Readme\n"),
					rename: async () => {
						throw new Error("Name taken");
					},
				},
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() => expect(treeItem("README.md")).not.toBeNull());
			expect(host.pane("readme")?.object?.id).toBe("/workspace/README.md");
			await expect.element(page.getByTestId("files-save")).toBeVisible();
		});

		it("refuses to rename while the tab is saving", async () => {
			let finishSave!: () => void;
			const rename = vi.fn(documents().rename!);
			await renderWithFilePane(
				{
					read: async () => text("# Readme\n"),
					rename,
					write: () =>
						new Promise((resolve) => {
							finishSave = () => resolve({ status: "saved", revision: "b".repeat(64) });
						}),
				},
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();
			await page.getByTestId("files-save").click();
			await vi.waitFor(() => expect(finishSave).toBeTypeOf("function"));

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() => expect(treeItem("README.md")).not.toBeNull());
			expect(rename).not.toHaveBeenCalled();
			finishSave();
		});

		it("warns that deleting it discards unsaved edits, and closes its tab once trashed", async () => {
			const trash = vi.fn(async () => ({ trashed: true as const }));
			const host = await renderWithFilePane(
				{ read: async () => text("# Readme\n"), trash },
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();

			await rightClick("README.md");
			await menuItem("delete").click();
			await expect
				.element(page.getByTestId("files-delete-unsaved"))
				.toHaveTextContent("“README.md” has unsaved changes. They will be lost.");
			await page.getByTestId("files-delete-cancel").click();
			expect(trash).not.toHaveBeenCalled();
			expect(host.pane("readme")).toBeDefined();

			await rightClick("README.md");
			await menuItem("delete").click();
			await page.getByTestId("files-delete-confirm").click();

			await vi.waitFor(() => expect(host.pane("readme")).toBeUndefined());
			expect(document.querySelector('[data-qa-id="files-unsaved-dialog"]')).toBeNull();
		});

		it("closes a clean tab whose file is trashed, without a warning", async () => {
			const host = await renderWithFilePane(
				{ read: async () => text("export {};\n") },
				openedFilePane("index", "/workspace/src/index.ts"),
			);
			await vi.waitFor(() => expect(diffsContentEditable()).not.toBeNull());

			await rightClick("src/");
			await menuItem("delete").click();
			await expect.element(page.getByTestId("files-delete-dialog")).toBeVisible();
			expect(document.querySelector('[data-qa-id="files-delete-unsaved"]')).toBeNull();
			await page.getByTestId("files-delete-confirm").click();

			await vi.waitFor(() => expect(host.pane("index")).toBeUndefined());
		});
	});

	describe("with a file open in a popped-out window", () => {
		/** The explorer in the main window and the file's pane in a pop-out. */
		async function renderAcrossWindows(overrides: Partial<DocumentMethods>, filePane: Pane) {
			const host = await bootFilesHost({
				documents: documents(overrides),
				panes: [filesPane("explorer"), filePane],
				activePaneId: filePane.id,
			});
			host.render(
				<div style={{ height: 250, width: 400, display: "flex" }}>
					<PaneHost host={host} paneId="explorer" />
				</div>,
			);
			const popOut = await host.openWindow("pop");
			popOut.render(
				<div style={{ height: 350, width: 400, display: "flex" }}>
					<PaneHost host={host} paneId={filePane.id} />
				</div>,
			);
			return host;
		}

		/** Waits until the explorer's window sees what the pop-out reported. */
		const reported = (host: FilesHost, matches: (entry: OpenFile) => boolean) =>
			vi.waitFor(() =>
				expect(
					host.renderer.kernelSdk.domainObjects.get(OpenFiles)?.getState().documents.some(matches),
				).toBe(true),
			);

		it("warns that deleting it discards the pop-out's unsaved edits", async () => {
			const trash = vi.fn(async () => ({ trashed: true as const }));
			const host = await renderAcrossWindows(
				{ read: async () => text("# Readme\n"), trash },
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();
			await reported(host, (entry) => entry.paneId === "readme" && entry.dirty);

			await rightClick("README.md");
			await menuItem("delete").click();

			await expect
				.element(page.getByTestId("files-delete-unsaved"))
				.toHaveTextContent("“README.md” has unsaved changes. They will be lost.");
			await page.getByTestId("files-delete-confirm").click();
			await vi.waitFor(() => expect(host.pane("readme")).toBeUndefined());
		});

		it("carries the pop-out's unsaved edits to the renamed file", async () => {
			const write = vi.fn<DocumentMethods["write"]>(async () => ({
				status: "saved" as const,
				revision: "b".repeat(64),
			}));
			const read = vi.fn<DocumentMethods["read"]>(async () => text("# Readme\n"));
			const host = await renderAcrossWindows(
				{ read, write },
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() => expect(host.pane("readme")?.object?.id).toBe("/workspace/GUIDE.md"));
			await expect.element(page.getByTestId("files-save")).toBeVisible();
			expect(document.querySelector('[data-qa-id="files-unsaved-dialog"]')).toBeNull();
			await page.getByTestId("files-save").click();
			await vi.waitFor(() =>
				expect(write).toHaveBeenCalledWith(
					expect.objectContaining({ relativePath: "GUIDE.md", expectedRevision: REVISION }),
				),
			);
			expect(write.mock.calls[0]?.[0].contents).toContain(EDIT);
			expect(read).toHaveBeenCalledTimes(1);
		});

		it("refuses to rename while the pop-out is saving", async () => {
			let finishSave!: () => void;
			const rename = vi.fn(documents().rename!);
			const host = await renderAcrossWindows(
				{
					read: async () => text("# Readme\n"),
					rename,
					write: () =>
						new Promise((resolve) => {
							finishSave = () => resolve({ status: "saved", revision: "b".repeat(64) });
						}),
				},
				openedFilePane("readme", "/workspace/README.md"),
			);
			await makeDirty();
			await page.getByTestId("files-save").click();
			await reported(host, (entry) => entry.paneId === "readme" && entry.saving);

			await renameEntry("README.md", "GUIDE.md");

			await vi.waitFor(() =>
				expect(host.toasts).toEqual([
					{ title: "Could not rename", description: "Wait for the save to finish, then rename." },
				]),
			);
			expect(rename).not.toHaveBeenCalled();
			finishSave();
		});
	});

	it("moves an entry to the trash only once the person confirms, removing its row at once", async () => {
		const trash = vi.fn(async () => ({ trashed: true as const }));
		const list = vi.fn(documents().list!);
		await renderExplorer({ trash, list });

		await rightClick("src/");
		await menuItem("delete").click();
		await vi.waitFor(() =>
			expect(document.querySelector('[data-qa-id="files-delete-dialog"]')?.textContent).toContain(
				"Delete folder “src”?",
			),
		);
		await page.getByTestId("files-delete-cancel").click();
		await expect.element(page.getByTestId("files-delete-dialog")).not.toBeInTheDocument();
		expect(trash).not.toHaveBeenCalled();

		await rightClick("README.md");
		await menuItem("delete").click();
		await page.getByTestId("files-delete-confirm").click();

		await vi.waitFor(() =>
			expect(trash).toHaveBeenCalledWith({
				workspaceDirectory: "/workspace",
				relativePath: "README.md",
			}),
		);
		await vi.waitFor(() => expect(treeItem("README.md")).toBeNull());
		expect(list).toHaveBeenCalledTimes(1);
	});

	it("keeps the row and reports it when the trash fails", async () => {
		const host = await renderExplorer({
			trash: async () => {
				throw new Error("Permission denied");
			},
		});

		await rightClick("README.md");
		await menuItem("delete").click();
		await page.getByTestId("files-delete-confirm").click();

		await vi.waitFor(() =>
			expect(host.toasts).toEqual([
				{ title: "Could not move to the trash", description: "Permission denied" },
			]),
		);
		expect(treeItem("README.md")).not.toBeNull();
	});
});
