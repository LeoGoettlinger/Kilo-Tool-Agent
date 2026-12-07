/** Reading Mode background surfaces; null follows the app's resolved light/dark on first entry. */
export const READING_BACKGROUNDS = ["light", "sepia", "dark"] as const;
export type ReadingBackground = (typeof READING_BACKGROUNDS)[number];

/** Prose typeface inside Reading Mode. */
export const READING_FONTS = ["sans", "serif"] as const;
export type ReadingFont = (typeof READING_FONTS)[number];

/** How the focused passage in Focus follows the reader. */
export const FOCUS_MOVES_WITH = ["scroll", "pointer", "keys"] as const;
export type FocusMovesWith = (typeof FOCUS_MOVES_WITH)[number];

/** Fixed dimming strength (75%) when "Dim other paragraphs" is turned on. */
export const READING_DIMMING_PERCENT = 75;

/** Text size steps are 1px each, relative to a surface's base size (16px in Reading Mode: 14px–26px). */
export const TEXT_SIZE_STEP_RANGE = { min: -2, max: 10 } as const;

/** Three line-height steps, tightest first: the type, the count and schemas derive from it. */
export const LINE_SPACINGS = [0, 1, 2] as const;
export const LINE_SPACING_COUNT = LINE_SPACINGS.length;
export type LineSpacing = (typeof LINE_SPACINGS)[number];
export const LINE_SPACING_LABELS = ["Tight", "Normal", "Loose"] as const;

/** Three reading column width steps, narrowest first (680px / 900px / 1140px). */
export const COLUMN_WIDTHS = [0, 1, 2] as const;
export const COLUMN_WIDTH_COUNT = COLUMN_WIDTHS.length;
export type ColumnWidth = (typeof COLUMN_WIDTHS)[number];
export const COLUMN_WIDTH_LABELS = ["Narrow", "Medium", "Wide"] as const;

export interface ReadingSettings {
	/** Explicit reading background, or null when never customized (follows app light/dark). */
	readonly background: ReadingBackground | null;
	/** Dims non-focused paragraphs at READING_DIMMING_PERCENT (75%) when true. */
	readonly dimOtherParagraphs: boolean;
	readonly font: ReadingFont;
	readonly textSizeStep: number;
	readonly lineSpacing: LineSpacing;
	readonly columnWidth: ColumnWidth;
}

export interface ReadingSettingsPatch {
	readonly background?: ReadingBackground | null;
	readonly dimOtherParagraphs?: boolean;
	readonly font?: ReadingFont;
	readonly textSizeStep?: number;
	readonly lineSpacing?: LineSpacing;
	readonly columnWidth?: ColumnWidth;
}

export const DEFAULT_READING_SETTINGS: ReadingSettings = {
	background: null,
	dimOtherParagraphs: false,
	font: "sans",
	textSizeStep: 0,
	lineSpacing: 1,
	columnWidth: 0,
};

const isObject = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
	return options.includes(value as T) ? (value as T) : fallback;
}

/** Keeps the valid parts of stored or patched settings and migrates legacy stored shapes. */
export function normalizeReadingSettings(value: unknown): ReadingSettings {
	const input = isObject(value) ? value : {};
	const defaults = DEFAULT_READING_SETTINGS;

	let background: ReadingBackground | null = defaults.background;
	if (READING_BACKGROUNDS.includes(input.background as ReadingBackground)) {
		background = input.background as ReadingBackground;
	} else if (input.background === null) {
		background = null;
	} else if (input.mode === "light" || input.mode === "dark") {
		background = input.mode;
	}

	const dimOtherParagraphs =
		typeof input.dimOtherParagraphs === "boolean"
			? input.dimOtherParagraphs
			: defaults.dimOtherParagraphs;

	const step = Number.isInteger(input.textSizeStep)
		? clamp(input.textSizeStep as number, TEXT_SIZE_STEP_RANGE.min, TEXT_SIZE_STEP_RANGE.max)
		: defaults.textSizeStep;

	const spacing = Number.isInteger(input.lineSpacing)
		? (clamp(input.lineSpacing as number, 0, LINE_SPACING_COUNT - 1) as LineSpacing)
		: defaults.lineSpacing;

	const width = Number.isInteger(input.columnWidth)
		? (clamp(input.columnWidth as number, 0, COLUMN_WIDTH_COUNT - 1) as ColumnWidth)
		: defaults.columnWidth;

	return {
		background,
		dimOtherParagraphs,
		font: oneOf(READING_FONTS, input.font, defaults.font),
		textSizeStep: step,
		lineSpacing: spacing,
		columnWidth: width,
	};
}

export function sameReadingSettings(a: ReadingSettings, b: ReadingSettings): boolean {
	return (
		a.background === b.background &&
		a.dimOtherParagraphs === b.dimOtherParagraphs &&
		a.font === b.font &&
		a.textSizeStep === b.textSizeStep &&
		a.lineSpacing === b.lineSpacing &&
		a.columnWidth === b.columnWidth
	);
}

export function isDefaultReadingSettings(settings: ReadingSettings): boolean {
	return sameReadingSettings(settings, DEFAULT_READING_SETTINGS);
}
