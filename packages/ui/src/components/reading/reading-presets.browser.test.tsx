import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import {
	EMPTY_READING_PRESETS,
	hasUnsavedReadingChanges,
	latestModifiedPreset,
	presetNameTaken,
	type ReadingPreset,
	type ReadingPresetsState,
} from "@kilo-desktop/ui/lib/reading/presets";
import {
	DEFAULT_READING_SETTINGS,
	normalizeReadingSettings,
	type ReadingSettings,
	type ReadingSettingsPatch,
} from "@kilo-desktop/ui/lib/reading/settings";

import { ReadingControl } from "./reading-control";
import type { ReadingPresetsControl } from "./reading-presets";

const LATE_NIGHT: ReadingSettings = {
	background: "dark",
	dimOtherParagraphs: false,
	font: "serif",
	textSizeStep: 2,
	lineSpacing: 2,
	columnWidth: 1,
};

const DAYTIME: ReadingSettings = {
	background: "light",
	dimOtherParagraphs: false,
	font: "sans",
	textSizeStep: 0,
	lineSpacing: 1,
	columnWidth: 0,
};

/** The Aa control over in-memory presets that behave like kilo.shell/reading-presets. */
function Harness({
	initialSettings = DEFAULT_READING_SETTINGS,
	initialPresets = EMPTY_READING_PRESETS,
	saveError,
}: {
	initialSettings?: ReadingSettings;
	initialPresets?: ReadingPresetsState;
	saveError?: string;
}) {
	const [settings, setSettings] = useState(initialSettings);
	const [state, setState] = useState(initialPresets);
	const [clock, setClock] = useState(100);
	const presets: ReadingPresetsControl = {
		state,
		unsaved: hasUnsavedReadingChanges(settings, state, "dark"),
		apply: async (id) => {
			const preset = state.presets.find((entry) => entry.id === id);
			setSettings(preset ? preset.settings : DEFAULT_READING_SETTINGS);
			setState({ ...state, activeId: preset ? preset.id : null });
		},
		save: async (name) => {
			if (saveError) throw new Error(saveError);
			if (presetNameTaken(state.presets, name))
				throw new Error("A reading preset named that already exists.");
			const resolved: ReadingSettings = {
				...settings,
				background: settings.background ?? "dark",
			};
			setSettings(resolved);
			const nextClock = clock + 1;
			setClock(nextClock);
			const preset: ReadingPreset = {
				id: `p${state.presets.length + 1}`,
				name,
				settings: resolved,
				updatedAt: nextClock,
			};
			setState({
				presets: [...state.presets, preset],
				activeId: preset.id,
			});
		},
		update: async (id) => {
			const nextClock = clock + 1;
			setClock(nextClock);
			setState({
				...state,
				activeId: id,
				presets: state.presets.map((preset) =>
					preset.id === id ? { ...preset, settings, updatedAt: nextClock } : preset,
				),
			});
		},
		rename: async (id, name) => {
			const nextClock = clock + 1;
			setClock(nextClock);
			setState({
				...state,
				presets: state.presets.map((preset) =>
					preset.id === id ? { ...preset, name, updatedAt: nextClock } : preset,
				),
			});
		},
		reportFailure: () => {},
		remove: async (id) => {
			const remaining = state.presets.filter((preset) => preset.id !== id);
			if (state.activeId !== id) {
				setState({ presets: remaining, activeId: state.activeId });
				return;
			}
			const next = latestModifiedPreset(remaining);
			if (next) setSettings(next.settings);
			setState({ presets: remaining, activeId: next?.id ?? null });
		},
	};
	const change = (patch: ReadingSettingsPatch) =>
		setSettings(normalizeReadingSettings({ ...settings, ...patch }));
	return (
		<div style={{ padding: "24px 24px 0 320px", display: "flex", justifyContent: "flex-end" }}>
			<ReadingControl settings={settings} onChange={change} appMode="dark" presets={presets} />
		</div>
	);
}

const twoPresets: ReadingPresetsState = {
	presets: [
		{ id: "day", name: "Daytime", settings: DAYTIME, updatedAt: 10 },
		{ id: "night", name: "Late night", settings: LATE_NIGHT, updatedAt: 20 },
	],
	activeId: "night",
};

const openPanel = () => page.getByTestId("reading-trigger").click();
const presetsTrigger = () => page.getByTestId("reading-presets-trigger");

afterEach(cleanup);

describe("ReadingControl presets", () => {
	it("saves a new preset in place in the popover header without closing the popover", async () => {
		render(<Harness />);
		await openPanel();

		await expect.element(presetsTrigger()).toHaveTextContent("Presets");
		await expect.element(page.getByTestId("reading-preset-save")).toBeVisible();

		await page.getByTestId("reading-font-serif").click();
		await page.getByTestId("reading-size-increase").click();
		await page.getByTestId("reading-preset-save").click();

		const nameInput = page.getByTestId("reading-preset-name");
		await expect.element(nameInput).toBeVisible();
		await expect.element(page.getByTestId("reading-popover")).toBeVisible();
		await expect.element(page.getByTestId("reading-preset-save-confirm")).toBeDisabled();

		await nameInput.fill("test");
		await userEvent.keyboard("{Enter}");

		await expect.element(nameInput).not.toBeInTheDocument();
		await expect.element(presetsTrigger()).toHaveTextContent("test");
		await expect.element(page.getByTestId("reading-presets-unsaved")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("reading-preset-save")).toBeDisabled();
	});

	it("cancels inline name entry with Escape while keeping the Aa popover open, and rejects duplicate names", async () => {
		render(
			<Harness initialSettings={LATE_NIGHT} initialPresets={{ ...twoPresets, activeId: null }} />,
		);
		await openPanel();
		await page.getByTestId("reading-preset-save").click();

		await page.getByTestId("reading-preset-name").fill("late NIGHT");
		await expect.element(page.getByText("A preset with this name already exists.")).toBeVisible();
		await expect.element(page.getByTestId("reading-preset-save-confirm")).toBeDisabled();

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("reading-preset-name")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("reading-popover")).toBeVisible();
	});

	it("prompts in place with plain 'Create new' and boxed 'Update' whenever an active preset is tweaked", async () => {
		render(<Harness initialSettings={LATE_NIGHT} initialPresets={twoPresets} />);
		await openPanel();

		await expect.element(presetsTrigger()).toHaveTextContent("Late night");
		await expect.element(page.getByTestId("reading-preset-update")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("reading-preset-create-new")).not.toBeInTheDocument();

		await page.getByTestId("reading-dimming-switch").click();

		await expect.element(page.getByTestId("reading-presets-unsaved")).toBeInTheDocument();
		await expect.element(page.getByTestId("reading-preset-save")).not.toBeInTheDocument();
		const createNew = page.getByTestId("reading-preset-create-new");
		const update = page.getByTestId("reading-preset-update");
		await expect.element(createNew).toHaveTextContent("Create new");
		await expect.element(update).toHaveTextContent("Update");

		await update.click();
		await expect.element(page.getByTestId("reading-presets-unsaved")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("reading-preset-update")).not.toBeInTheDocument();

		// Tweak again and choose Create new -> opens inline Preset name input
		await page.getByTestId("reading-size-increase").click();
		await page.getByTestId("reading-preset-create-new").click();
		await page.getByTestId("reading-preset-name").fill("Focused serif");
		await page.getByTestId("reading-preset-save-confirm").click();

		await expect.element(presetsTrigger()).toHaveTextContent("Focused serif");
		await expect.element(page.getByTestId("reading-presets-unsaved")).not.toBeInTheDocument();
	});

	it("switches, renames inline via the edit button, and deletes with confirmation in the dropdown", async () => {
		render(<Harness initialSettings={LATE_NIGHT} initialPresets={twoPresets} />);
		await openPanel();
		await presetsTrigger().click();

		const nightItem = page.getByRole("menuitem", { name: "Apply Late night" });
		await expect.element(nightItem).toHaveAttribute("aria-current", "true");

		// Inline rename via edit icon
		await page.getByTestId("reading-preset-rename-day").click();
		const renameInput = page.getByTestId("reading-preset-rename-input");
		await renameInput.fill("Late night");
		await expect.element(page.getByTestId("reading-preset-rename-save")).toBeDisabled();
		await renameInput.fill("Morning");
		await userEvent.keyboard("{Enter}");

		await expect.element(page.getByRole("menuitem", { name: "Apply Morning" })).toBeVisible();

		// Switch to Morning
		await page.getByRole("menuitem", { name: "Apply Morning" }).click();
		await expect.element(presetsTrigger()).toHaveTextContent("Morning");
		await expect
			.element(page.getByRole("radio", { name: "Light" }))
			.toHaveAttribute("aria-checked", "true");

		// Reopen dropdown and delete Morning with confirmation -> falls back to remaining Late night
		await presetsTrigger().click();
		await page.getByTestId("reading-preset-delete-day").click();
		const confirm = page.getByTestId("reading-preset-delete-dialog");
		await expect.element(confirm).toMatchTextContent(/Delete Morning\?/);
		await page.getByTestId("reading-preset-delete-confirm").click();

		await expect.element(confirm).not.toBeInTheDocument();
		await expect.element(presetsTrigger()).toHaveTextContent("Late night");
	});

	it("shows main's error inline when saving fails", async () => {
		render(
			<Harness initialSettings={LATE_NIGHT} saveError="You can save up to 100 reading presets." />,
		);
		await openPanel();
		await page.getByTestId("reading-preset-save").click();
		await page.getByTestId("reading-preset-name").fill("Late night");

		await page.getByTestId("reading-preset-save-confirm").click();

		await expect
			.element(page.getByTestId("reading-preset-error"))
			.toHaveTextContent("You can save up to 100 reading presets.");
	});
});
