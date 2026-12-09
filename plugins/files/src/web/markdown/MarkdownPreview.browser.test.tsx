import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { testPlugin } from "@kilo-desktop/kernel/testing";
import {
	ResourceAction,
	singleResource,
	type ResourceActionTarget,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import { FILE_OBJECT_TYPE } from "../../contracts/panes.js";
import { bootFilesHost, WORK_SESSION_ID } from "../../test/files-host.js";
import type { ReadFile } from "../documents.js";
import { MarkdownPreview } from "./MarkdownPreview.js";

const read: ReadFile = async () => ({
	kind: "text",
	contents: "",
	byteLength: 0,
	truncated: false,
	revision: "a".repeat(64),
});

afterEach(cleanup);

describe("MarkdownPreview", () => {
	it("keeps a rendered Mermaid diagram mounted across parent re-renders", async () => {
		const onOpenFile = vi.fn();
		const preview = () => (
			<MarkdownPreview
				contents={"# Diagram\n\n```mermaid\nflowchart LR\n  Start --> Done\n```"}
				onOpenFile={onOpenFile}
				read={read}
				relativePath="docs/readme.md"
				workspaceDirectory="/workspace/project"
			/>
		);
		const { rerender } = render(preview());
		await expect.element(page.getByRole("img", { name: "Mermaid diagram" })).toBeVisible();
		const svg = document.querySelector('[data-qa-id="mermaid-diagram"] svg');
		expect(svg).not.toBeNull();

		rerender(preview());
		rerender(preview());

		expect(document.querySelector('[data-qa-id="mermaid-diagram"] svg')).toBe(svg);
		expect(document.querySelector('[data-qa-id="mermaid-diagram"]')?.textContent).not.toContain(
			"Rendering diagram",
		);
	});

	it("offers resource actions from right-clicking a relative file link in preview", async () => {
		const onOpenFile = vi.fn();
		const onReveal = vi.fn();
		const onCopyPath = vi.fn();
		const actionsPlugin = testPlugin("test.preview-resource-actions", {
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
						appliesTo: (target: ResourceActionTarget) =>
							singleResource(target)?.ref.type === FILE_OBJECT_TYPE,
						run: (target: ResourceActionTarget) => onReveal(target),
					});
					sdk.extensions.implement(ResourceAction, "copy-path", {
						appliesTo: (target: ResourceActionTarget) =>
							singleResource(target)?.ref.type === FILE_OBJECT_TYPE,
						run: (target: ResourceActionTarget) => onCopyPath(target),
					});
				},
			},
		});
		const host = await bootFilesHost({
			folders: [{ path: "/workspace/project", isPrimary: true }],
			renderer: [actionsPlugin],
		});

		host.render(
			<MarkdownPreview
				contents="Read [the guide](./guide.md) first."
				onOpenFile={onOpenFile}
				read={read}
				relativePath="docs/readme.md"
				workspaceDirectory="/workspace/project"
				workSessionId={WORK_SESSION_ID}
			/>,
		);

		const openMenu = async () => {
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
			await expect.element(page.getByTestId("markdown-file-link-menu")).toBeVisible();
		};

		await openMenu();
		await page.getByTestId("markdown-file-link-menu-reveal-in-file-manager").click();
		await vi.waitFor(() =>
			expect(onReveal).toHaveBeenCalledWith({
				workSessionId: WORK_SESSION_ID,
				resources: [{ ref: { type: FILE_OBJECT_TYPE, id: "/workspace/project/docs/guide.md" } }],
			}),
		);

		await openMenu();
		await page.getByTestId("markdown-file-link-menu-copy-path").click();
		await vi.waitFor(() =>
			expect(onCopyPath).toHaveBeenCalledWith({
				workSessionId: WORK_SESSION_ID,
				resources: [{ ref: { type: FILE_OBJECT_TYPE, id: "/workspace/project/docs/guide.md" } }],
			}),
		);

		await openMenu();
		await page.getByTestId("markdown-file-link-menu-open").click();
		expect(onOpenFile).toHaveBeenCalledWith("docs/guide.md");
	});
});
