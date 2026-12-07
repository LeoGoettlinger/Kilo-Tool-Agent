import { createElement, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { testPlugin } from "@kilo-desktop/kernel/testing";
import {
	MarkdownExtension,
	type ChatMarkdownContext,
	type MarkdownExtensionImplementation,
} from "@kilo-desktop/plugin-chat/contracts";
import {
	ResourceAction,
	singleResource,
	type ResourceActionTarget,
} from "@kilo-desktop/plugin-work-sessions/contracts";
import { MarkdownAnchor, MarkdownContent } from "@kilo-desktop/ui/components/markdown-content";

import type { FileLinkResolution } from "../../contracts/models.js";
import { FILE_OBJECT_TYPE, FILES_PANE_KIND } from "../../contracts/panes.js";
import {
	bootFilesHost,
	WORK_SESSION_ID,
	type FilesHost,
	type FilesHostOptions,
} from "../../test/files-host.js";
import type { DocumentMethods } from "../documents.js";

const CONTEXT: ChatMarkdownContext = {
	workSessionId: WORK_SESSION_ID,
	workspaceFolders: [{ path: "/workspace/project", isPrimary: true }],
};

const exactAt = (relativePath: string): FileLinkResolution => ({
	kind: "exact",
	paths: [relativePath],
	truncated: false,
});

/** kilo.files' markdown extension as kilo.chat makes it for a transcript. */
function extensionOf(host: FilesHost) {
	const contribution = host.renderer.extensions
		.list(MarkdownExtension)
		.find((candidate) => candidate.key === "kilo.files/file-links");
	const implementation = contribution?.implementation as MarkdownExtensionImplementation;
	return implementation(CONTEXT);
}

async function boot(
	documents: Partial<DocumentMethods>,
	options: Omit<FilesHostOptions, "documents" | "folders"> = {},
) {
	return bootFilesHost({ ...options, documents, folders: CONTEXT.workspaceFolders });
}

const opened = (path: string) => ({
	workSessionId: WORK_SESSION_ID,
	ref: { type: FILE_OBJECT_TYPE, id: `/workspace/project/${path}` },
});

describe("kilo.files' markdown extension", () => {
	it("renders a compact file chip that opens the file at its line and column", async () => {
		const host = await boot({
			resolveFileLink: async ({ relativePath }) => exactAt(relativePath),
			existingPaths: async () => ({ paths: [] }),
		});
		const FileAnchor = extensionOf(host).decorateComponents?.({ a: MarkdownAnchor }).a;
		if (typeof FileAnchor !== "function") throw new Error("Expected an anchor component");

		host.render(
			createElement(FileAnchor, {
				href: "apps/desktop/AGENTS.md#L42C7",
				children: "apps/desktop/AGENTS.md",
				"data-file-parent-suffix": "apps/desktop",
			} as ComponentProps<"a">),
		);

		const chip = page.getByTestId("markdown-file-link");
		await expect.element(chip).toHaveTextContent("AGENTS.md · apps/desktop · L42:C7");
		expect(chip.element().querySelector("[data-pierre-file-icon]")).not.toBeNull();

		await chip.click();
		await vi.waitFor(() => expect(host.openedObjects).toEqual([opened("apps/desktop/AGENTS.md")]));
		await vi.waitFor(() =>
			expect(host.sessionPanes().panes).toEqual([
				expect.objectContaining({
					kind: FILES_PANE_KIND,
					metadata: expect.objectContaining({ line: "42", column: "7" }),
				}),
			]),
		);
		expect(host.sessionPanes().panes[0]?.metadata.revealRequest).toMatch(/^[\w-]{36}$/u);
	});

	it("renders qualifying inline-code paths as file chips without a root existence check", async () => {
		const existingPaths = vi.fn(async () => ({ paths: [] }));
		const host = await boot({
			existingPaths,
			resolveFileLink: async ({ relativePath }) => exactAt(relativePath),
		});

		host.render(
			<MarkdownContent text="`notebooks/analysis.ipynb`" extensions={[extensionOf(host)]} />,
		);

		const chip = page.getByTestId("markdown-file-link");
		await expect.element(chip).toHaveTextContent("analysis.ipynb");
		await chip.click();
		await vi.waitFor(() =>
			expect(host.openedObjects).toEqual([opened("notebooks/analysis.ipynb")]),
		);
		expect(host.updates).toEqual([]);
		expect(existingPaths).not.toHaveBeenCalled();
	});

	it("renders a bare inline filename when it exists in the workspace", async () => {
		const existingPaths = vi.fn(async () => ({ paths: ["README.md"] }));
		const host = await boot({ existingPaths });
		const FileCode = extensionOf(host).decorateComponents?.({}).code;
		if (typeof FileCode !== "function") throw new Error("Expected a code component");
		const inlineCodeNode = (value: string) => ({
			type: "element" as const,
			tagName: "code",
			properties: { "data-inline-code": "" },
			children: [{ type: "text" as const, value }],
		});

		host.render(
			<>
				{createElement(FileCode, { children: "README.md", node: inlineCodeNode("README.md") })}
				{" and "}
				{createElement(FileCode, { children: "node.meta", node: inlineCodeNode("node.meta") })}
			</>,
		);

		const chip = page.getByTestId("markdown-file-link");
		await expect.element(chip).toHaveTextContent("README.md");
		expect(
			[...document.querySelectorAll("code")].some((element) => element.textContent === "node.meta"),
		).toBe(true);
		expect(existingPaths).toHaveBeenCalledTimes(1);
		expect(existingPaths).toHaveBeenCalledWith({
			workspaceDirectory: "/workspace/project",
			relativePaths: ["README.md", "node.meta"],
		});
	});

	it("renders plain paths as file chips only when they exist in the workspace", async () => {
		const list = vi.fn(async () => ({
			paths: ["AGENTS.md", "docs/", "docs/TESTING.md"],
			truncated: false,
		}));
		const existingPaths = vi.fn(async () => ({ paths: ["AGENTS.md", "docs/TESTING.md"] }));
		const host = await boot({
			existingPaths,
			list,
			resolveFileLink: async ({ relativePath }) => exactAt(relativePath),
		});

		const { container } = host.render(
			<MarkdownContent
				text={"- AGENTS.md\n- docs/TESTING.md\n- docs/missing.md"}
				extensions={[extensionOf(host)]}
			/>,
		);

		await expect
			.poll(() => container.querySelectorAll('[data-qa-id="markdown-file-link"]').length)
			.toBe(2);
		expect(
			[...container.querySelectorAll('[data-qa-id="markdown-file-link"]')].map((chip) =>
				chip.getAttribute("title"),
			),
		).toEqual(["AGENTS.md", "docs/TESTING.md"]);
		expect(container.querySelector('a[title="docs/missing.md"]')).toBeNull();
		expect(container.textContent).toContain("docs/missing.md");
		(container.querySelector('a[title="docs/TESTING.md"]') as HTMLAnchorElement).click();
		await vi.waitFor(() => expect(host.openedObjects).toEqual([opened("docs/TESTING.md")]));
		expect(existingPaths).toHaveBeenCalledTimes(1);
		expect(existingPaths).toHaveBeenCalledWith({
			workspaceDirectory: "/workspace/project",
			relativePaths: ["AGENTS.md", "docs/TESTING.md", "docs/missing.md"],
		});
		expect(list).not.toHaveBeenCalled();
	});

	describe("clicking an unresolved link", () => {
		async function renderSubfolderLink(resolution: FileLinkResolution) {
			const resolveFileLink = vi.fn(async () => resolution);
			const host = await boot({ resolveFileLink });
			host.render(
				<MarkdownContent text={"`src/kilo-plugin/index.ts`"} extensions={[extensionOf(host)]} />,
			);
			return { host, resolveFileLink };
		}

		it("opens the single suffix match", async () => {
			const { host, resolveFileLink } = await renderSubfolderLink({
				kind: "matches",
				paths: ["plugins/notebook/src/kilo-plugin/index.ts"],
				truncated: false,
			});

			await page.getByTestId("markdown-file-link").click();

			await vi.waitFor(() =>
				expect(host.openedObjects).toEqual([opened("plugins/notebook/src/kilo-plugin/index.ts")]),
			);
			expect(resolveFileLink).toHaveBeenCalledWith({
				workspaceDirectory: "/workspace/project",
				relativePath: "src/kilo-plugin/index.ts",
			});
		});

		it("offers a picker for several matches and opens only the chosen file", async () => {
			const { host } = await renderSubfolderLink({
				kind: "matches",
				paths: ["a/src/kilo-plugin/index.ts", "b/src/kilo-plugin/index.ts"],
				truncated: false,
			});

			await page.getByTestId("markdown-file-link").click();
			await page.getByTestId("file-link-candidate-b/src/kilo-plugin/index.ts").click();

			await vi.waitFor(() =>
				expect(host.openedObjects).toEqual([opened("b/src/kilo-plugin/index.ts")]),
			);
		});

		it("reports a missing file and does not open the Files pane", async () => {
			const { host } = await renderSubfolderLink({ kind: "none", paths: [], truncated: false });

			await page.getByTestId("markdown-file-link").click();

			await expect
				.element(page.getByText("File not found: src/kilo-plugin/index.ts", { exact: true }))
				.toBeVisible();
			expect(host.openedObjects).toEqual([]);
		});

		it("says the search was incomplete when a missing file was truncated", async () => {
			const { host } = await renderSubfolderLink({ kind: "none", paths: [], truncated: true });

			await page.getByTestId("markdown-file-link").click();

			await expect
				.element(
					page.getByText("File not found: src/kilo-plugin/index.ts. The search was incomplete."),
				)
				.toBeVisible();
			expect(host.openedObjects).toEqual([]);
		});
	});

	describe("right-clicking a file link", () => {
		function resourceActionsPlugin(
			onReveal: (target: ResourceActionTarget) => void,
			onCopyPath: (target: ResourceActionTarget) => void,
		) {
			return testPlugin("test.resource-actions", {
				manifest: {
					contributes: {
						extensions: {
							"kilo.work-sessions/resource-action": [
								{ id: "reveal-in-file-manager", title: "Show in Finder", group: "open", order: 20 },
								{ id: "copy-path", title: "Copy path", group: "path", order: 10 },
							],
						},
					},
				},
				entry: {
					register: (sdk) => {
						sdk.extensions.implement(ResourceAction, "reveal-in-file-manager", {
							appliesTo: (target) => singleResource(target)?.ref.type === FILE_OBJECT_TYPE,
							run: (target) => onReveal(target),
						});
						sdk.extensions.implement(ResourceAction, "copy-path", {
							appliesTo: (target) => singleResource(target)?.ref.type === FILE_OBJECT_TYPE,
							run: (target) => onCopyPath(target),
						});
					},
				},
			});
		}

		async function rightClickChip(): Promise<void> {
			const chip = page.getByTestId("markdown-file-link");
			await expect.element(chip).toBeVisible();
			const element = chip.element();
			const { left, top } = element.getBoundingClientRect();
			element.dispatchEvent(
				new MouseEvent("contextmenu", {
					bubbles: true,
					cancelable: true,
					button: 2,
					clientX: left + 8,
					clientY: top + 8,
				}),
			);
		}

		it("renders resource actions in groups and opens the resolved file in an external editor", async () => {
			const onReveal = vi.fn();
			const onCopyPath = vi.fn();
			const openExternalEditor = vi.fn(async () => ({ opened: true as const }));
			const insertMention = vi.fn();
			const host = await boot(
				{
					listExternalEditors: async () => ({ editors: ["vscode", "cursor"] }),
					openExternalEditor,
					resolveFileLink: async () => ({
						kind: "matches",
						paths: ["packages/app/src/index.ts"],
						truncated: false,
					}),
				},
				{
					insertMention,
					renderer: [resourceActionsPlugin(onReveal, onCopyPath)],
				},
			);

			host.render(<MarkdownContent text={"`src/index.ts`"} extensions={[extensionOf(host)]} />);

			await rightClickChip();
			await expect.element(page.getByTestId("markdown-file-link-menu")).toBeVisible();
			await expect.element(page.getByTestId("markdown-file-link-menu-open")).toBeVisible();
			await expect
				.element(page.getByTestId("markdown-file-link-menu-reveal-in-file-manager"))
				.toBeVisible();
			await expect.element(page.getByTestId("markdown-file-link-menu-add-to-chat")).toBeVisible();
			await expect.element(page.getByTestId("markdown-file-link-menu-copy-path")).toBeVisible();

			await page.getByTestId("markdown-file-link-menu-open-with").click();
			await page.getByTestId("markdown-file-link-menu-open-with-vscode").click();

			await vi.waitFor(() =>
				expect(openExternalEditor).toHaveBeenCalledWith({
					workspaceDirectory: "/workspace/project",
					relativePath: "packages/app/src/index.ts",
					editor: "vscode",
				}),
			);
		});

		it("reveals the resolved file from the context menu", async () => {
			const onReveal = vi.fn();
			const onCopyPath = vi.fn();
			const host = await boot(
				{
					resolveFileLink: async () => ({
						kind: "matches",
						paths: ["nested/handoff/anaconda_agent_handoff.zip"],
						truncated: false,
					}),
				},
				{ renderer: [resourceActionsPlugin(onReveal, onCopyPath)] },
			);

			host.render(
				<MarkdownContent
					text="[anaconda_agent_handoff.zip](handoff/anaconda_agent_handoff.zip)"
					extensions={[extensionOf(host)]}
				/>,
			);

			await rightClickChip();
			await page.getByTestId("markdown-file-link-menu-reveal-in-file-manager").click();

			await vi.waitFor(() =>
				expect(onReveal).toHaveBeenCalledWith({
					workSessionId: WORK_SESSION_ID,
					resources: [
						{
							ref: {
								type: FILE_OBJECT_TYPE,
								id: "/workspace/project/nested/handoff/anaconda_agent_handoff.zip",
							},
						},
					],
				}),
			);
		});

		it("opens the candidate picker before running a resource action on an ambiguous link", async () => {
			const onReveal = vi.fn();
			const onCopyPath = vi.fn();
			const host = await boot(
				{
					resolveFileLink: async () => ({
						kind: "matches",
						paths: ["a/src/kilo-plugin/index.ts", "b/src/kilo-plugin/index.ts"],
						truncated: false,
					}),
				},
				{ renderer: [resourceActionsPlugin(onReveal, onCopyPath)] },
			);

			host.render(
				<MarkdownContent text={"`src/kilo-plugin/index.ts`"} extensions={[extensionOf(host)]} />,
			);

			await rightClickChip();
			await page.getByTestId("markdown-file-link-menu-reveal-in-file-manager").click();
			await page.getByTestId("file-link-candidate-b/src/kilo-plugin/index.ts").click();

			await vi.waitFor(() =>
				expect(onReveal).toHaveBeenCalledWith({
					workSessionId: WORK_SESSION_ID,
					resources: [
						{
							ref: {
								type: FILE_OBJECT_TYPE,
								id: "/workspace/project/b/src/kilo-plugin/index.ts",
							},
						},
					],
				}),
			);
		});

		it("falls back to the literal path for path-group actions when a file is missing, while reporting not found for others", async () => {
			const onReveal = vi.fn();
			const onCopyPath = vi.fn();
			const host = await boot(
				{
					resolveFileLink: async () => ({ kind: "none", paths: [], truncated: false }),
				},
				{ renderer: [resourceActionsPlugin(onReveal, onCopyPath)] },
			);

			host.render(
				<MarkdownContent
					text="[missing.zip](missing/missing.zip)"
					extensions={[extensionOf(host)]}
				/>,
			);

			await rightClickChip();
			await page.getByTestId("markdown-file-link-menu-copy-path").click();
			await vi.waitFor(() =>
				expect(onCopyPath).toHaveBeenCalledWith({
					workSessionId: WORK_SESSION_ID,
					resources: [
						{ ref: { type: FILE_OBJECT_TYPE, id: "/workspace/project/missing/missing.zip" } },
					],
				}),
			);

			await rightClickChip();
			await page.getByTestId("markdown-file-link-menu-reveal-in-file-manager").click();
			await expect
				.element(page.getByText("File not found: missing/missing.zip", { exact: true }))
				.toBeVisible();
			expect(onReveal).not.toHaveBeenCalled();
		});

		it("omits the context menu when no resource actions apply", async () => {
			const host = await boot({
				listExternalEditors: async () => ({ editors: [] }),
				resolveFileLink: async ({ relativePath }) => exactAt(relativePath),
			});

			host.render(<MarkdownContent text={"`docs/TESTING.md`"} extensions={[extensionOf(host)]} />);

			await rightClickChip();
			await expect.element(page.getByTestId("markdown-file-link-menu")).not.toBeInTheDocument();
		});

		it("shows Open with when a chip mounts before external editor discovery completes", async () => {
			let resolveEditors!: (value: { editors: ("vscode" | "cursor")[] }) => void;
			const editorsPromise = new Promise<{ editors: ("vscode" | "cursor")[] }>((resolve) => {
				resolveEditors = resolve;
			});
			const openExternalEditor = vi.fn(async () => ({ opened: true as const }));
			const host = await boot({
				listExternalEditors: () => editorsPromise,
				openExternalEditor,
				resolveFileLink: async ({ relativePath }) => exactAt(relativePath),
			});

			host.render(<MarkdownContent text={"`docs/TESTING.md`"} extensions={[extensionOf(host)]} />);

			// Before discovery resolves, no resource actions apply.
			await rightClickChip();
			await expect.element(page.getByTestId("markdown-file-link-menu")).not.toBeInTheDocument();

			resolveEditors({ editors: ["vscode"] });
			await vi.waitFor(async () => {
				await rightClickChip();
				await expect.element(page.getByTestId("markdown-file-link-menu-open-with")).toBeVisible();
			});

			await page.getByTestId("markdown-file-link-menu-open-with").click();
			await page.getByTestId("markdown-file-link-menu-open-with-vscode").click();
			await vi.waitFor(() =>
				expect(openExternalEditor).toHaveBeenCalledWith({
					workspaceDirectory: "/workspace/project",
					relativePath: "docs/TESTING.md",
					editor: "vscode",
				}),
			);
		});
	});
});
