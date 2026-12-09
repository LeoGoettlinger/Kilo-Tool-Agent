import { z } from "zod";

import { defineDomainObject, method } from "@kilo-desktop/kernel";
import {
	READING_PRESET_ID_MAX,
	READING_PRESET_LIMIT,
	READING_PRESET_NAME_MAX,
	type ReadingPreset,
	type ReadingPresetsState,
} from "@kilo-desktop/ui/lib/reading/presets";
import {
	COLUMN_WIDTHS,
	LINE_SPACINGS,
	READING_BACKGROUNDS,
	READING_FONTS,
	TEXT_SIZE_STEP_RANGE,
	type ReadingSettings,
} from "@kilo-desktop/ui/lib/reading/settings";

const nothing = z.undefined();
const lineSpacingSchema = z.union(LINE_SPACINGS.map((step) => z.literal(step)));
const columnWidthSchema = z.union(COLUMN_WIDTHS.map((step) => z.literal(step)));

export const readingStateSchema = z.object({
	/** Light, Sepia or Dark; null follows the app's current dark/light setting. */
	background: z.enum(READING_BACKGROUNDS).nullable(),
	dimOtherParagraphs: z.boolean(),
	font: z.enum(READING_FONTS),
	textSizeStep: z.number().int().min(TEXT_SIZE_STEP_RANGE.min).max(TEXT_SIZE_STEP_RANGE.max),
	lineSpacing: lineSpacingSchema,
	columnWidth: columnWidthSchema,
}) as unknown as z.ZodType<ReadingSettings>;

export const readingPatchSchema = z.object({
	background: z.enum(READING_BACKGROUNDS).nullable().optional(),
	dimOtherParagraphs: z.boolean().optional(),
	font: z.enum(READING_FONTS).optional(),
	textSizeStep: z
		.number()
		.int()
		.min(TEXT_SIZE_STEP_RANGE.min)
		.max(TEXT_SIZE_STEP_RANGE.max)
		.optional(),
	lineSpacing: lineSpacingSchema.optional(),
	columnWidth: columnWidthSchema.optional(),
});
export type ReadingPatch = z.output<typeof readingPatchSchema>;

/**
 * Reading Mode preferences shared by every window: background, paragraph
 * dimming, font, text size step and line height. Owned by kilo.shell so every
 * reading surface in any plugin reads one set.
 */
export const Reading = defineDomainObject({
	id: "kilo.shell/reading",
	home: "main",
	description:
		"Reading preferences for long text: reading theme, text size, line spacing and Focus.",
	state: readingStateSchema,
	methods: {
		update: method(readingPatchSchema, readingStateSchema),
		reset: method(nothing, readingStateSchema),
	},
});

const presetId = z.string().min(1).max(READING_PRESET_ID_MAX);
const presetName = z.string().trim().min(1).max(READING_PRESET_NAME_MAX);

export const readingPresetSchema = z.object({
	id: presetId,
	name: presetName,
	settings: readingStateSchema,
	updatedAt: z.number().int().min(0),
}) as unknown as z.ZodType<ReadingPreset>;

export const readingPresetsStateSchema = z.object({
	presets: z.array(readingPresetSchema).max(READING_PRESET_LIMIT),
	activeId: presetId.nullable(),
}) as unknown as z.ZodType<ReadingPresetsState>;

/**
 * Named snapshots of the Reading preferences, shared by every window. Applying
 * one replaces the Reading preferences everywhere; `activeId` names the preset
 * last applied, saved or updated, so the Aa control can show it and prompt to
 * update or create a new one once the preferences move on. The most recently
 * modified preset (`updatedAt`) is applied automatically when Kilo opens.
 */
export const ReadingPresets = defineDomainObject({
	id: "kilo.shell/reading-presets",
	home: "main",
	description: "Saved reading presets, the one in use and the one applied when Kilo opens.",
	state: readingPresetsStateSchema,
	methods: {
		/** Saves the current Reading preferences as a new preset, which becomes the active one. */
		save: method(
			z.object({
				name: presetName,
				fallbackBackground: z.enum(["light", "dark"]).optional(),
			}),
			readingPresetSchema,
		),
		/**
		 * Replaces the Reading preferences with the preset's; null resets to the
		 * standard preferences and leaves no preset active.
		 */
		apply: method(z.object({ id: presetId.nullable() }), readingStateSchema),
		/** Overwrites the preset with the current Reading preferences. */
		update: method(z.object({ id: presetId }), readingPresetSchema),
		rename: method(z.object({ id: presetId, name: presetName }), nothing),
		remove: method(z.object({ id: presetId }), nothing),
	},
});

export const readingUsageStateSchema = z.object({
	focusVisits: z.number().int().min(0),
	lastFocusEnteredAt: z.number().nullable(),
	lastFocusExit: z.object({ at: z.number() }).nullable(),
});
export type ReadingUsageState = z.output<typeof readingUsageStateSchema>;

/**
 * Local counts of Focus visits. Read only to derive bucketed telemetry fields
 * (first visit, lifetime visits, days since the last); the raw values are
 * never sent.
 */
export const ReadingUsage = defineDomainObject({
	id: "kilo.shell/reading-usage",
	home: "main",
	description: "Local counts of Focus visits, for content-free telemetry only.",
	state: readingUsageStateSchema,
	methods: {
		/** Counts a visit; answers the state from before it. */
		recordFocusEntered: method(nothing, readingUsageStateSchema),
		recordFocusExited: method(z.undefined(), nothing),
	},
});

export const READING_DOMAIN_OBJECTS = [Reading, ReadingPresets, ReadingUsage];
