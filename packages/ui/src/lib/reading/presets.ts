import type { ResolvedColorScheme } from "../../themes/theme-tokens";
import {
	isDefaultReadingSettings,
	normalizeReadingSettings,
	sameReadingSettings,
	type ReadingSettings,
} from "./settings";

/** Same limits as layout presets, so both preset lists behave alike. */
export const READING_PRESET_NAME_MAX = 100;
export const READING_PRESET_LIMIT = 100;
export const READING_PRESET_ID_MAX = 128;

export interface ReadingPreset {
	readonly id: string;
	readonly name: string;
	readonly settings: ReadingSettings;
	/** Epoch ms when created, updated or renamed; the newest preset is used at launch. */
	readonly updatedAt: number;
}

export interface ReadingPresetsState {
	readonly presets: readonly ReadingPreset[];
	/** The preset last applied, saved or updated; the live settings may have moved on from it. */
	readonly activeId: string | null;
}

export const EMPTY_READING_PRESETS: ReadingPresetsState = {
	presets: [],
	activeId: null,
};

const isObject = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

/** The trimmed name, or null when it is empty or too long. */
export function normalizePresetName(name: unknown): string | null {
	if (typeof name !== "string") return null;
	const trimmed = name.trim();
	return trimmed.length > 0 && trimmed.length <= READING_PRESET_NAME_MAX ? trimmed : null;
}

/** Whether another preset already uses this name (case-insensitive). */
export function presetNameTaken(
	presets: readonly ReadingPreset[],
	name: string,
	exceptId?: string,
): boolean {
	const wanted = name.trim().toLocaleLowerCase();
	return presets.some(
		(preset) => preset.id !== exceptId && preset.name.toLocaleLowerCase() === wanted,
	);
}

function normalizeId(id: unknown): string | null {
	return typeof id === "string" && id.length > 0 && id.length <= READING_PRESET_ID_MAX ? id : null;
}

/**
 * Keeps the valid presets of stored state: each needs an id and a name, ids
 * and names are unique, settings are normalized, the list is capped, and
 * pointers to presets that are gone become null.
 */
export function normalizeReadingPresets(value: unknown): ReadingPresetsState {
	const input = isObject(value) ? value : {};
	const entries = Array.isArray(input.presets) ? input.presets : [];
	const presets: ReadingPreset[] = [];
	for (const entry of entries) {
		if (presets.length >= READING_PRESET_LIMIT) break;
		if (!isObject(entry)) continue;
		const id = normalizeId(entry.id);
		const name = normalizePresetName(entry.name);
		if (id === null || name === null) continue;
		if (presets.some((preset) => preset.id === id) || presetNameTaken(presets, name)) continue;
		const updatedAt =
			typeof entry.updatedAt === "number" &&
			Number.isFinite(entry.updatedAt) &&
			entry.updatedAt >= 0
				? Math.floor(entry.updatedAt)
				: presets.length;
		presets.push({ id, name, settings: normalizeReadingSettings(entry.settings), updatedAt });
	}
	const activeId =
		typeof input.activeId === "string" && presets.some((preset) => preset.id === input.activeId)
			? input.activeId
			: null;
	return { presets, activeId };
}

export function activeReadingPreset(state: ReadingPresetsState): ReadingPreset | null {
	return state.presets.find((preset) => preset.id === state.activeId) ?? null;
}

/** The most recently modified preset (ties go to the later entry). */
export function latestModifiedPreset(presets: readonly ReadingPreset[]): ReadingPreset | null {
	let best: ReadingPreset | null = null;
	for (const preset of presets) {
		if (best === null || preset.updatedAt >= best.updatedAt) best = preset;
	}
	return best;
}

/**
 * Whether the live settings differ from the active preset (resolving a `null`
 * background against `appMode`), or, with none active, from the defaults.
 */
export function hasUnsavedReadingChanges(
	live: ReadingSettings,
	state: ReadingPresetsState,
	appMode: ResolvedColorScheme,
): boolean {
	const active = activeReadingPreset(state);
	if (!active) return !isDefaultReadingSettings(live);
	const resolvedLive: ReadingSettings = {
		...live,
		background: live.background ?? appMode,
	};
	const resolvedPreset: ReadingSettings = {
		...active.settings,
		background: active.settings.background ?? appMode,
	};
	return !sameReadingSettings(resolvedLive, resolvedPreset);
}
