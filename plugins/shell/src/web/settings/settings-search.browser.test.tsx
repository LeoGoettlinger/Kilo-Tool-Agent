import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { KernelCommand, KernelDataCollection } from "@kilo-desktop/kernel";
import { Switch } from "@kilo-desktop/ui/components/switch";
import {
	SettingsPageHeader,
	SettingsTarget,
} from "@kilo-desktop/ui/components/settings-page-header";

import { Navigation, SettingsSection, ShortcutsPanel } from "../../contracts";
import { contributor, expectSettingTargets, renderShell } from "../../testing";

function editorPlugin() {
	return contributor(
		"acme.editor",
		{
			"kilo.shell/settings-section": [
				{ id: "editor", title: "Editor" },
				{ id: "hidden", title: "Hidden", when: { all: ["acme.editor/never"] } },
			],
			"kilo.shell/setting": [
				{ id: "word-wrap", title: "Word wrap", section: "editor", keywords: ["soft wrap"] },
				{ id: "wrap-column", title: "Wrap column", section: "acme.editor/editor" },
				{ id: "secret", title: "Secret wrap", section: "hidden" },
			],
		},
		(sdk) => {
			sdk.extensions.implement(SettingsSection, "editor", {
				component: () => (
					<div className="flex flex-col gap-6">
						<SettingsPageHeader />
						{/* Tall enough that the wrap column starts out of view. */}
						<div className="h-[200vh]" />
						<SettingsTarget setting="acme.editor/word-wrap">
							<Switch aria-label="Word wrap" data-qa-id="word-wrap-switch" />
						</SettingsTarget>
						<SettingsTarget setting="acme.editor/wrap-column">
							<input aria-label="Wrap column" data-qa-id="wrap-column-input" />
						</SettingsTarget>
					</div>
				),
			});
			sdk.extensions.implement(SettingsSection, "hidden", { component: () => null });
		},
	);
}

async function search(query: string) {
	await page.getByTestId("nav-settings").click();
	await page.getByTestId("settings-search").fill(query);
}

describe("settings search", () => {
	it("finds a setting by a keyword and jumps to its row", async () => {
		await renderShell([editorPlugin()]);
		await search("soft wrap");

		await page.getByTestId("settings-result-acme.editor/word-wrap").click();

		await expect.element(page.getByTestId("settings-section-heading")).toHaveTextContent("Editor");
		await expect.element(page.getByTestId("word-wrap-switch")).toHaveFocus();
		// Only the page scrolls; the modal's frame (header, rail) stays put.
		expect(page.getByTestId("settings-modal").element().scrollTop).toBe(0);
		// The jump is spent once reached, so going back doesn't replay it.
		await expect.poll(() => window.location.hash).toBe("#/settings/editor");
	});

	it("ranks titles that start with the query first and leaves out settings on hidden sections", async () => {
		await renderShell([editorPlugin()]);
		await search("wrap");

		const results = page.getByTestId("settings-results").getByTestId(/^settings-result-/);
		await expect
			.poll(() => results.elements().map((result) => result.dataset.qaId))
			.toEqual([
				"settings-result-acme.editor/wrap-column",
				"settings-result-acme.editor/word-wrap",
			]);
	});

	it("moves from the search into the results with the arrow keys", async () => {
		await renderShell([editorPlugin()]);
		await search("column");

		await userEvent.keyboard("{ArrowDown}");
		await expect.element(page.getByTestId("settings-result-acme.editor/wrap-column")).toHaveFocus();
		await userEvent.keyboard("{Enter}");

		await expect.element(page.getByTestId("wrap-column-input")).toHaveFocus();
	});

	it("clears the search with Escape before Escape closes Settings", async () => {
		await renderShell([editorPlugin()]);
		await search("wrap");

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("settings-search")).toHaveValue("");
		await expect.element(page.getByTestId("settings-page")).toBeVisible();

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("settings-page")).not.toBeInTheDocument();
	});

	it("says when nothing matches", async () => {
		await renderShell([editorPlugin()]);
		await search("zzz");

		await expect.element(page.getByTestId("settings-search-empty")).toBeVisible();
	});

	it("opens Settings to a setting from openSettings, without naming its section", async () => {
		const { renderer } = await renderShell([editorPlugin()]);

		const navigation = renderer.sdkFor("acme.editor").domainObjects.get(Navigation)!;
		await navigation.methods.openSettings({ setting: "acme.editor/wrap-column" });

		await expect.element(page.getByTestId("wrap-column-input")).toHaveFocus();
	});

	it("finds a command's shortcut on the Shortcuts page", async () => {
		await renderShell([
			contributor(
				"acme.cmds",
				{ "kernel/command": [{ id: "deploy", title: "Deploy app", keybinding: "Mod+Alt+D" }] },
				(sdk) => sdk.extensions.implement(KernelCommand, "deploy", () => {}),
			),
		]);
		await search("deploy");

		await page.getByTestId("settings-result-kilo.shell/shortcut.acme.cmds:deploy").click();

		await expect.element(page.getByTestId("shortcut-recorder-acme.cmds/deploy")).toHaveFocus();
	});

	it("includes when-gated declared shortcuts and excludes commands claimed by a ShortcutsPanel", async () => {
		await renderShell([
			contributor(
				"acme.cmds",
				{
					"kernel/command": [
						{
							id: "contextual",
							title: "Contextual shortcut",
							keybinding: "Mod+Alt+C",
							when: { all: ["acme.cmds/inactive"] },
						},
						{
							id: "claimed",
							title: "Claimed shortcut",
							keybinding: "Mod+Alt+P",
						},
					],
					"kilo.shell/shortcuts-panel": [
						{ id: "custom-panel", title: "Custom panel", commands: ["acme.cmds/claimed"] },
					],
				},
				(sdk) => {
					sdk.extensions.implement(KernelCommand, "contextual", () => {});
					sdk.extensions.implement(KernelCommand, "claimed", () => {});
					sdk.extensions.implement(ShortcutsPanel, "custom-panel", { component: () => null });
				},
			),
		]);
		await search("contextual");
		await page.getByTestId("settings-result-kilo.shell/shortcut.acme.cmds:contextual").click();
		await expect.element(page.getByTestId("shortcut-recorder-acme.cmds/contextual")).toHaveFocus();

		await page.getByTestId("settings-search").fill("claimed shortcut");
		await expect.element(page.getByTestId("settings-search-empty")).toBeVisible();
	});

	it("resets the Settings scroll position when switching to another section", async () => {
		await renderShell([editorPlugin()]);
		await search("wrap column");
		await page.getByTestId("settings-result-acme.editor/wrap-column").click();
		await expect.element(page.getByTestId("wrap-column-input")).toHaveFocus();

		const scroller = page.getByTestId("settings-page").element().children[1] as HTMLElement;
		await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);

		await page.getByTestId("settings-search").fill("");
		await userEvent.keyboard("{Tab}");
		await page.getByTestId("settings-section-appearance").click();
		await expect
			.element(page.getByTestId("settings-section-heading"))
			.toHaveTextContent("Appearance");
		await expect.poll(() => scroller.scrollTop).toBe(0);
	});

	it("marks the row of every setting kilo.shell declares", async () => {
		const { renderer } = await renderShell([], {
			desktop: true,
			// Privacy shows its row once the data-collection choice is known.
			beforeRender: (main) => {
				main.kernelSdk.domainObjects.provide(KernelDataCollection, () => ({
					initialState: {
						choice: true,
						allowed: true,
						installationId: "i",
						environment: "preview",
					},
					methods: { setChoice: () => {} },
				}));
			},
		});

		await expectSettingTargets(renderer, "kilo.shell");
	});
});
