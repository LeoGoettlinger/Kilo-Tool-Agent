import { describe, expect, it } from "vitest";

import {
	DEFAULT_READING_SETTINGS,
	READING_DIMMING_PERCENT,
	isDefaultReadingSettings,
	normalizeReadingSettings,
} from "./settings";

describe("reading settings", () => {
	it("defaults to auto background, dimming off (75% when enabled), sans, size step 0, normal spacing and narrow width", () => {
		expect(DEFAULT_READING_SETTINGS).toEqual({
			background: null,
			dimOtherParagraphs: false,
			font: "sans",
			textSizeStep: 0,
			lineSpacing: 1,
			columnWidth: 0,
		});
		expect(READING_DIMMING_PERCENT).toBe(75);
	});

	it("keeps valid values, migrates legacy fields and replaces invalid values with defaults", () => {
		expect(
			normalizeReadingSettings({
				background: "sepia",
				dimOtherParagraphs: true,
				font: "serif",
				textSizeStep: 3,
				lineSpacing: 2,
				columnWidth: 2,
			}),
		).toEqual({
			background: "sepia",
			dimOtherParagraphs: true,
			font: "serif",
			textSizeStep: 3,
			lineSpacing: 2,
			columnWidth: 2,
		});
		expect(
			normalizeReadingSettings({
				background: "solarized",
				dimOtherParagraphs: "lots",
				font: "comic",
				textSizeStep: 2.5,
				lineSpacing: "wide",
				columnWidth: "wide",
			}),
		).toEqual(DEFAULT_READING_SETTINGS);
		expect(normalizeReadingSettings(null)).toEqual(DEFAULT_READING_SETTINGS);
	});

	it("clamps the size step to -2…+10 and line spacing / column width to 0…2", () => {
		const clamped = normalizeReadingSettings({ textSizeStep: 40, lineSpacing: 9, columnWidth: 7 });
		expect(clamped.textSizeStep).toBe(10);
		expect(clamped.lineSpacing).toBe(2);
		expect(clamped.columnWidth).toBe(2);
		expect(normalizeReadingSettings({ textSizeStep: -9, columnWidth: -3 })).toMatchObject({
			textSizeStep: -2,
			columnWidth: 0,
		});
	});

	it("tells the defaults apart from any change", () => {
		expect(isDefaultReadingSettings(DEFAULT_READING_SETTINGS)).toBe(true);
		expect(isDefaultReadingSettings({ ...DEFAULT_READING_SETTINGS, background: "dark" })).toBe(
			false,
		);
		expect(
			isDefaultReadingSettings({
				...DEFAULT_READING_SETTINGS,
				dimOtherParagraphs: true,
			}),
		).toBe(false);
		expect(
			isDefaultReadingSettings({
				...DEFAULT_READING_SETTINGS,
				columnWidth: 1,
			}),
		).toBe(false);
	});
});
