import { describe, expect, it } from "vitest";

import { DEFAULT_READING_SETTINGS } from "./settings";
import { READING_SERIF_FONT, readingTypography } from "./typography";

describe("reading typography", () => {
	it("sets Focus at 16px on 28px lines and 680px width by default, headings at 18px", () => {
		const focus = readingTypography("focus", DEFAULT_READING_SETTINGS);

		expect(focus.fontSize).toBe(16);
		expect(focus.lineHeight).toBe(1.75);
		expect(focus.fontSize * focus.lineHeight).toBe(28);
		expect(focus.headingSize).toBe(18);
		expect(focus.blockGap).toBe(16);
		expect(focus.columnWidth).toBe(680);
	});

	it("steps the size by 1px and maps the three spacings, three column widths and font family", () => {
		const settings = {
			...DEFAULT_READING_SETTINGS,
			font: "serif" as const,
			textSizeStep: 3,
			lineSpacing: 2 as const,
			columnWidth: 2 as const,
		};

		expect(readingTypography("focus", settings)).toMatchObject({
			fontFamily: READING_SERIF_FONT,
			fontSize: 19,
			headingSize: 21,
			lineHeight: 2,
			columnWidth: 1140,
		});
		expect(
			readingTypography("focus", { ...settings, lineSpacing: 0, columnWidth: 1 }),
		).toMatchObject({
			fontSize: 19,
			lineHeight: 1.5,
			columnWidth: 900,
		});
	});

	it("gives CSS variables that scale the Focus column's text sizes and font", () => {
		const vars = readingTypography("focus", DEFAULT_READING_SETTINGS).cssVars;

		expect(vars).toEqual({
			"--app-ui-text-size": "16px",
			"--app-chat-text-size": "16px",
			"--leading-relaxed": "1.75",
			"--reading-line-height": "1.75",
			"--focus-font-family": "var(--font-sans)",
		});
	});
});
