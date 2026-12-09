import { describe, expect, it } from "vitest";

import {
	EMPTY_READING_PRESETS,
	READING_PRESET_LIMIT,
	activeReadingPreset,
	hasUnsavedReadingChanges,
	latestModifiedPreset,
	normalizePresetName,
	normalizeReadingPresets,
	presetNameTaken,
	type ReadingPreset,
} from "./presets";
import { DEFAULT_READING_SETTINGS, type ReadingSettings } from "./settings";

const LATE_NIGHT: ReadingSettings = {
	background: "dark",
	dimOtherParagraphs: true,
	font: "serif",
	textSizeStep: 2,
	lineSpacing: 2,
	columnWidth: 1,
};

const preset = (
	id: string,
	name: string,
	settings: ReadingSettings = { ...DEFAULT_READING_SETTINGS, background: "dark" },
	updatedAt = 0,
): ReadingPreset => ({
	id,
	name,
	settings,
	updatedAt,
});

describe("reading preset names", () => {
	it("trims names and rejects empty or over-long ones", () => {
		expect(normalizePresetName("  Late night ")).toBe("Late night");
		expect(normalizePresetName("   ")).toBeNull();
		expect(normalizePresetName("x".repeat(101))).toBeNull();
		expect(normalizePresetName("x".repeat(100))).toHaveLength(100);
		expect(normalizePresetName(42)).toBeNull();
	});

	it("finds a taken name regardless of case, except on the preset being renamed", () => {
		const presets = [preset("a", "Late night")];
		expect(presetNameTaken(presets, "late NIGHT")).toBe(true);
		expect(presetNameTaken(presets, " Late night ", "a")).toBe(false);
		expect(presetNameTaken(presets, "Daytime")).toBe(false);
	});
});

describe("normalizeReadingPresets", () => {
	it("keeps valid presets, normalizes settings and preserves or assigns updatedAt", () => {
		const state = normalizeReadingPresets({
			presets: [
				{ id: "a", name: " Late night ", settings: LATE_NIGHT, updatedAt: 200 },
				{ id: "b", name: "Legacy", settings: { textSizeStep: 40 } },
			],
			activeId: "a",
			defaultId: "b",
		});
		expect(state).toEqual({
			presets: [
				preset("a", "Late night", LATE_NIGHT, 200),
				preset("b", "Legacy", { ...DEFAULT_READING_SETTINGS, textSizeStep: 10 }, 1),
			],
			activeId: "a",
		});
	});

	it("drops broken entries, duplicate ids and names, and dangling pointers", () => {
		const state = normalizeReadingPresets({
			presets: [
				{ id: "a", name: "One" },
				{ id: "", name: "No id" },
				{ id: "b", name: "" },
				{ id: "a", name: "Same id" },
				{ id: "c", name: "ONE" },
				"junk",
			],
			activeId: "gone",
		});
		expect(state).toEqual({
			presets: [preset("a", "One", DEFAULT_READING_SETTINGS, 0)],
			activeId: null,
		});
	});

	it("caps the list and falls back to empty for junk", () => {
		const many = Array.from({ length: READING_PRESET_LIMIT + 5 }, (_, index) =>
			preset(`p${index}`, `Preset ${index}`),
		);
		expect(normalizeReadingPresets({ presets: many }).presets).toHaveLength(READING_PRESET_LIMIT);
		expect(normalizeReadingPresets(null)).toEqual(EMPTY_READING_PRESETS);
	});
});

describe("latestModifiedPreset, active preset and unsaved changes", () => {
	it("picks the preset with the highest updatedAt (breaking ties by later position)", () => {
		expect(latestModifiedPreset([])).toBeNull();
		expect(
			latestModifiedPreset([
				preset("a", "Daytime", DEFAULT_READING_SETTINGS, 100),
				preset("b", "Late night", LATE_NIGHT, 250),
				preset("c", "Midday", DEFAULT_READING_SETTINGS, 150),
			])?.id,
		).toBe("b");
		expect(
			latestModifiedPreset([
				preset("a", "First", DEFAULT_READING_SETTINGS, 100),
				preset("b", "Second", LATE_NIGHT, 100),
			])?.id,
		).toBe("b");
	});

	it("resolves the active preset and compares live settings (resolving null background against app mode)", () => {
		const state = {
			presets: [preset("a", "Late night", LATE_NIGHT, 100)],
			activeId: "a",
		};
		expect(activeReadingPreset(state)?.name).toBe("Late night");
		expect(activeReadingPreset({ ...state, activeId: null })).toBeNull();

		expect(hasUnsavedReadingChanges(LATE_NIGHT, state, "dark")).toBe(false);
		expect(hasUnsavedReadingChanges({ ...LATE_NIGHT, background: null }, state, "dark")).toBe(
			false,
		);
		expect(hasUnsavedReadingChanges({ ...LATE_NIGHT, background: null }, state, "light")).toBe(
			true,
		);
		expect(hasUnsavedReadingChanges({ ...LATE_NIGHT, textSizeStep: 3 }, state, "dark")).toBe(true);
		expect(hasUnsavedReadingChanges({ ...LATE_NIGHT, columnWidth: 2 }, state, "dark")).toBe(true);

		const none = { ...state, activeId: null };
		expect(hasUnsavedReadingChanges(DEFAULT_READING_SETTINGS, none, "dark")).toBe(false);
		expect(hasUnsavedReadingChanges(LATE_NIGHT, none, "dark")).toBe(true);
	});
});
