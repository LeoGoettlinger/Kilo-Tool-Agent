import {
	click,
	expectElementToBeHidden,
	expectElementToBeVisible,
	expectElementToContainText,
	expectElementToHaveAttribute,
	fill,
	getLocatorByTestId,
} from "@anaconda/playwright-utils";
import { getPage } from "@anaconda/playwright-utils/page-utils";

/**
 * Reading Mode in an open session's Agent pane: the full-window take-over
 * (entered from a paragraph's "Read from here" button or the last reply's
 * Read action), saving reply text, the Saved page it lands on, and reading
 * presets in the take-over's top-right Aa menu.
 */
export class ReadingPage {
	private readonly agentPane = () => getLocatorByTestId("kilo-agent-pane");
	private readonly replyParagraph = (text: string) =>
		this.agentPane().locator('[data-reading-surface="reply"]').getByText(text).first();
	private readonly focusRailButton = () => getLocatorByTestId("chat-focus-rail-button");
	private readonly readReplyButton = () => getLocatorByTestId("chat-message-read");
	private readonly takeover = () => getLocatorByTestId("shell-takeover");
	private readonly focusContent = () => getLocatorByTestId("chat-focus-content");
	private readonly saveButton = () => getLocatorByTestId("chat-selection-menu-save");
	private readonly toastView = () => getLocatorByTestId("chat-saved-toast-view");
	private readonly savedView = () => getLocatorByTestId("saved-view");
	private readonly savedRows = () => getLocatorByTestId("saved-row");
	private readonly aa = (id: string) => getLocatorByTestId(`chat-reading-focus-${id}`);
	private readonly presetsTrigger = () => this.aa("presets-trigger");
	private readonly presetMenuItem = (name: string) =>
		getPage().getByRole("menuitem", { name: `Apply ${name}` });

	/** Hovers a reply paragraph and enters Reading Mode from its "Read from here" button. */
	async focusFrom(text: string): Promise<void> {
		await this.replyParagraph(text).hover();
		await click(this.focusRailButton());
		await expectElementToBeVisible(this.takeover(), {
			message: "Focus should cover the whole window.",
		});
		await expectElementToContainText(this.focusContent(), text, {
			message: "Focus should show the reply.",
		});
	}

	async exitFocusWithEscape(): Promise<void> {
		await getPage().keyboard.press("Escape");
		await expectElementToBeHidden(this.takeover(), { message: "Esc should leave Focus." });
	}

	/** Selects a reply paragraph (triple click) and saves it from the selection menu. */
	async saveParagraph(text: string): Promise<void> {
		await this.replyParagraph(text).click({ clickCount: 3 });
		await click(this.saveButton());
	}

	/** Opens the Saved page from the "Added to Saved" toast. */
	async viewSavedFromToast(): Promise<void> {
		await click(this.toastView());
		await expectElementToBeVisible(this.savedView(), {
			message: "View should open the Saved page.",
		});
	}

	async verifySavedRow(text: string): Promise<void> {
		await expectElementToContainText(this.savedRows().first(), text, {
			message: "The saved text should be listed on the Saved page.",
		});
	}

	/** Clicks the saved row and checks the chat is back in view. */
	async openSavedRow(text: string): Promise<void> {
		await click(this.savedRows().filter({ hasText: text }).getByTestId("saved-row-open"));
		await expectElementToBeVisible(this.replyParagraph(text), {
			message: "Opening a saved row should go back to its chat.",
		});
	}

	/** Enters Reading Mode from the last reply's Read action and opens its top-right Aa menu. */
	async openReadingPanel(): Promise<void> {
		await click(this.readReplyButton());
		await expectElementToBeVisible(this.takeover(), {
			message: "Read should open Reading Mode.",
		});
		await click(this.aa("trigger"));
		await expectElementToBeVisible(this.aa("popover"), {
			message: "The Aa button should open the reading settings.",
		});
	}

	async pickBackground(name: "Light" | "Sepia" | "Dark"): Promise<void> {
		await click(this.aa("popover").getByRole("radio", { name }));
		await expectElementToHaveAttribute(
			this.aa("popover").getByRole("radio", { name }),
			"aria-checked",
			"true",
			{ message: `${name} should be the selected background.` },
		);
	}

	async makeTextLarger(): Promise<void> {
		await click(this.aa("size-increase"));
	}

	/** Saves the current settings as a new preset from the header's Save, named in place. */
	async savePreset(name: string): Promise<void> {
		await click(this.aa("preset-save"));
		await this.nameNewPreset(name);
	}

	/** After a tweak to the active preset, saves it as a new preset from "Create new". */
	async createNewPreset(name: string): Promise<void> {
		await expectElementToBeVisible(this.aa("presets-unsaved"), {
			message: "Tweaking the active preset should mark it unsaved.",
		});
		await click(this.aa("preset-create-new"));
		await this.nameNewPreset(name);
	}

	private async nameNewPreset(name: string): Promise<void> {
		await fill(this.aa("preset-name"), name);
		await click(this.aa("preset-save-confirm"));
		await expectElementToBeHidden(this.aa("preset-name"), {
			message: "Saving should close the inline name field.",
		});
		await this.verifyActivePreset(name);
	}

	/** The presets button names the active preset and shows nothing unsaved. */
	async verifyActivePreset(name: string): Promise<void> {
		await expectElementToContainText(this.presetsTrigger(), name, {
			message: `The presets button should name ${name}.`,
		});
		await expectElementToBeHidden(this.aa("presets-unsaved"), {
			message: "The active preset should have no unsaved changes.",
		});
	}

	async applyPreset(name: string): Promise<void> {
		await click(this.presetsTrigger());
		await click(this.presetMenuItem(name));
		await this.verifyActivePreset(name);
	}

	/** Updates the tweaked active preset from the boxed Update button that replaced Save. */
	async updateActivePreset(name: string): Promise<void> {
		await expectElementToHaveAttribute(this.aa("preset-update"), "aria-label", `Update “${name}”`, {
			message: "The header should offer to update the edited preset.",
		});
		await click(this.aa("preset-update"));
		await this.verifyActivePreset(name);
	}

	/** Renames a preset in place from its pencil button in the presets menu. */
	async renamePreset(from: string, to: string): Promise<void> {
		await click(this.presetsTrigger());
		const row = this.aa("presets-menu").locator('[data-qa-id^="chat-reading-focus-preset-row-"]', {
			hasText: from,
		});
		await row.hover();
		await click(row.getByRole("button", { name: `Rename ${from}` }));
		await fill(this.aa("preset-rename-input"), to);
		await click(this.aa("preset-rename-save"));
		await expectElementToBeVisible(this.presetMenuItem(to), {
			message: `The preset should be listed as ${to}.`,
		});
		await getPage().keyboard.press("Escape");
	}

	/** Deletes a preset from its trash button in the presets menu, confirming the dialog. */
	async deletePreset(name: string): Promise<void> {
		await click(this.presetsTrigger());
		const row = this.aa("presets-menu").locator('[data-qa-id^="chat-reading-focus-preset-row-"]', {
			hasText: name,
		});
		await row.hover();
		await click(row.getByRole("button", { name: `Delete ${name}` }));
		await click(this.aa("preset-delete-confirm"));
		await expectElementToBeHidden(this.aa("preset-delete-dialog"), {
			message: "Confirming should close the delete dialog.",
		});
		await click(this.presetsTrigger());
		await expectElementToBeHidden(this.presetMenuItem(name), {
			message: `${name} should no longer be listed.`,
		});
		await getPage().keyboard.press("Escape");
	}
}
