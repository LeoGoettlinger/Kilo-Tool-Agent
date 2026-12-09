import type { ReadingSettings } from "./settings";

/**
 * Where reading text is set: "focus" is the Reading Mode take-over's column.
 */
export type ReadingSurface = "chat" | "focus";

/** Focus column: body 16px on 28px lines, 18px semibold headings, 16px between blocks. */
export const FOCUS_BASE_SIZE = 16;
const FOCUS_HEADING_DELTA = 2;
export const FOCUS_BLOCK_GAP = 16;
export const FOCUS_COLUMN_WIDTHS = [680, 900, 1140] as const;
export const FOCUS_COLUMN_WIDTH = FOCUS_COLUMN_WIDTHS[0];

export const READING_SERIF_FONT = 'ui-serif, Charter, Georgia, Cambria, "Times New Roman", serif';

const LINE_HEIGHTS: Record<ReadingSurface, readonly [number, number, number]> = {
	chat: [1.35, 1.5, 1.7],
	focus: [1.5, 1.75, 2],
};

export interface ReadingTypography {
	readonly fontFamily: string;
	readonly fontSize: number;
	readonly headingSize: number;
	readonly lineHeight: number;
	readonly blockGap: number;
	readonly columnWidth: number;
	/**
	 * Scoped on the surface's root: Tailwind's `text-*` sizes derive from
	 * `--app-ui-text-size`, so headings and code scale with the body.
	 */
	readonly cssVars: Readonly<Record<string, string>>;
}

/** `base` is the surface's step-0 size; Focus always starts from 16px. */
export function readingTypography(
	surface: ReadingSurface,
	settings: ReadingSettings,
	base: number = FOCUS_BASE_SIZE,
): ReadingTypography {
	const fontFamily = settings.font === "serif" ? READING_SERIF_FONT : "var(--font-sans)";
	const fontSize = (surface === "focus" ? FOCUS_BASE_SIZE : base) + settings.textSizeStep;
	const lineHeight = LINE_HEIGHTS[surface][settings.lineSpacing];
	const columnWidth = FOCUS_COLUMN_WIDTHS[settings.columnWidth];
	return {
		fontFamily,
		fontSize,
		headingSize: fontSize + FOCUS_HEADING_DELTA,
		lineHeight,
		blockGap: FOCUS_BLOCK_GAP,
		columnWidth,
		cssVars: {
			"--app-ui-text-size": `${fontSize}px`,
			"--app-chat-text-size": `${fontSize}px`,
			"--leading-relaxed": String(lineHeight),
			"--reading-line-height": String(lineHeight),
			"--focus-font-family": fontFamily,
		},
	};
}
