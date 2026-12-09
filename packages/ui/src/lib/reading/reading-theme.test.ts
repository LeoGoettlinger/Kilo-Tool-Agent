import { describe, expect, it } from "vitest";

import {
	READING_BACKGROUND_OPTIONS,
	readingBackgroundStyle,
	resolveReadingBackground,
} from "./reading-theme";
import {
	DEFAULT_READING_SETTINGS,
	READING_DIMMING_PERCENT,
	normalizeReadingSettings,
} from "./settings";
import { READING_SERIF_FONT, readingTypography } from "./typography";

describe("reading settings & normalization", () => {
	it("defaults to auto background, dimming off (75% when enabled), sans font, 16px step 0, normal line height, narrow width", () => {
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

	it("migrates legacy stored reading settings with Dim other paragraphs off and narrow width by default", () => {
		expect(
			normalizeReadingSettings({
				themeId: "gruvbox",
				mode: "dark",
				textSizeStep: 3,
				lineSpacing: 3,
				focus: { movesWith: "keys", dimming: 60 },
			}),
		).toEqual({
			background: "dark",
			dimOtherParagraphs: false,
			font: "sans",
			textSizeStep: 3,
			lineSpacing: 2,
			columnWidth: 0,
		});

		expect(
			normalizeReadingSettings({
				themeId: null,
				mode: "auto",
				textSizeStep: 0,
				lineSpacing: 1,
				focus: { movesWith: "scroll", dimming: 60 },
			}),
		).toEqual(DEFAULT_READING_SETTINGS);
	});
});

describe("reading background & typography", () => {
	it("defaults background to the app's current dark/light setting on first entry", () => {
		expect(resolveReadingBackground(DEFAULT_READING_SETTINGS, "dark")).toBe("dark");
		expect(resolveReadingBackground(DEFAULT_READING_SETTINGS, "light")).toBe("light");
	});

	it("uses an explicit Light, Sepia or Dark background when chosen", () => {
		expect(
			resolveReadingBackground({ ...DEFAULT_READING_SETTINGS, background: "sepia" }, "dark"),
		).toBe("sepia");
		expect(
			resolveReadingBackground({ ...DEFAULT_READING_SETTINGS, background: "light" }, "dark"),
		).toBe("light");
	});

	it("builds theme tokens and color scheme for Light, Sepia and Dark", () => {
		const sepia = readingBackgroundStyle("sepia");
		expect(sepia.scheme).toBe("light");
		expect(sepia.attributes).toEqual({ "data-theme": "light" });
		expect(sepia.style.colorScheme).toBe("light");
		expect(sepia.style["--background" as never]).toBe("#f5eedc");
		expect(sepia.style["--foreground" as never]).toBe("#2f271e");
		expect(sepia.style["--pane-surface" as never]).toBe("var(--background)");

		const dark = readingBackgroundStyle("dark");
		expect(dark.scheme).toBe("dark");
		expect(dark.attributes).toEqual({ "data-theme": "dark" });

		const light = readingBackgroundStyle("light");
		expect(light.scheme).toBe("light");
		expect(light.attributes).toEqual({ "data-theme": "light" });
	});

	it("lists the three background preview options in order: Light, Sepia, Dark", () => {
		expect(READING_BACKGROUND_OPTIONS.map((option) => option.label)).toEqual([
			"Light",
			"Sepia",
			"Dark",
		]);
		expect(READING_BACKGROUND_OPTIONS.map((option) => option.value)).toEqual([
			"light",
			"sepia",
			"dark",
		]);
	});

	it("resolves Sans vs Serif font and 3 line-height steps in Focus typography", () => {
		const sans = readingTypography("focus", DEFAULT_READING_SETTINGS);
		expect(sans.fontFamily).toBe("var(--font-sans)");
		expect(sans.lineHeight).toBe(1.75);
		expect(sans.cssVars["--focus-font-family"]).toBe("var(--font-sans)");

		const serifLoose = readingTypography("focus", {
			...DEFAULT_READING_SETTINGS,
			font: "serif",
			textSizeStep: 2,
			lineSpacing: 2,
		});
		expect(serifLoose.fontFamily).toBe(READING_SERIF_FONT);
		expect(serifLoose.fontSize).toBe(18);
		expect(serifLoose.lineHeight).toBe(2);
		expect(serifLoose.cssVars["--focus-font-family"]).toBe(READING_SERIF_FONT);
	});
});
