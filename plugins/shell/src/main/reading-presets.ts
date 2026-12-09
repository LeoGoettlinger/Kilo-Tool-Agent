import { KernelError, type DomainObjectProvider, type PluginSdk } from "@kilo-desktop/kernel";
import {
	READING_PRESET_LIMIT,
	latestModifiedPreset,
	presetNameTaken,
	type ReadingPreset,
	type ReadingPresetsState,
} from "@kilo-desktop/ui/lib/reading/presets";
import {
	DEFAULT_READING_SETTINGS,
	type ReadingSettings,
} from "@kilo-desktop/ui/lib/reading/settings";

import { ReadingPresets } from "../contracts";

export interface ReadingPresetsDeps {
	readonly initialState: ReadingPresetsState;
	/** The current Reading preferences, the only source of a snapshot. */
	readonly current: () => ReadingSettings;
	/** Replaces the Reading preferences (saved and published). */
	readonly replace: (settings: ReadingSettings) => ReadingSettings;
	readonly persist: (state: ReadingPresetsState) => void;
	readonly now?: () => number;
	readonly createId?: () => string;
}

/**
 * Provides `kilo.shell/reading-presets` next to the Reading preferences.
 * Which preset to start from at launch (the most recently modified one) is
 * decided by the caller before Reading is provided, so the first Reading
 * state a window sees is already that preset's. Names are unique regardless
 * of case; a save beyond the limit or a name already taken is refused with a
 * VALIDATION error.
 */
export function provideReadingPresets(
	sdk: PluginSdk,
	deps: ReadingPresetsDeps,
): DomainObjectProvider<typeof ReadingPresets> {
	const createId = deps.createId ?? (() => crypto.randomUUID());
	const now = deps.now ?? Date.now;

	const provider: DomainObjectProvider<typeof ReadingPresets> = sdk.domainObjects.provide(
		ReadingPresets,
		() => ({
			initialState: deps.initialState,
			methods: {
				save: ({ name, fallbackBackground }) => {
					const state = provider.state;
					if (state.presets.length >= READING_PRESET_LIMIT) {
						throw new KernelError(
							"VALIDATION",
							`You can save up to ${READING_PRESET_LIMIT} reading presets.`,
						);
					}
					requireFreeName(state, name);
					const live = deps.current();
					const settings: ReadingSettings =
						live.background === null
							? deps.replace({ ...live, background: fallbackBackground ?? "dark" })
							: live;
					const preset: ReadingPreset = {
						id: createId(),
						name,
						settings,
						updatedAt: Math.max(0, Math.floor(now())),
					};
					write({
						presets: [...state.presets, preset],
						activeId: preset.id,
					});
					return preset;
				},
				apply: ({ id }) => {
					if (id === null) {
						const applied = deps.replace(DEFAULT_READING_SETTINGS);
						write({ ...provider.state, activeId: null });
						return applied;
					}
					const preset = requirePreset(provider.state, id);
					const applied = deps.replace(preset.settings);
					write({ ...provider.state, activeId: id });
					return applied;
				},
				update: ({ id }) => {
					const state = provider.state;
					const existing = requirePreset(state, id);
					const live = deps.current();
					const settings: ReadingSettings =
						live.background === null
							? deps.replace({ ...live, background: existing.settings.background ?? "dark" })
							: live;
					const updated: ReadingPreset = {
						...existing,
						settings,
						updatedAt: Math.max(0, Math.floor(now())),
					};
					write({
						presets: state.presets.map((preset) => (preset.id === id ? updated : preset)),
						activeId: id,
					});
					return updated;
				},
				rename: ({ id, name }) => {
					const state = provider.state;
					requirePreset(state, id);
					requireFreeName(state, name, id);
					const updatedAt = Math.max(0, Math.floor(now()));
					write({
						...state,
						presets: state.presets.map((preset) =>
							preset.id === id ? { ...preset, name, updatedAt } : preset,
						),
					});
				},
				remove: ({ id }) => {
					const state = provider.state;
					requirePreset(state, id);
					const remaining = state.presets.filter((preset) => preset.id !== id);
					if (state.activeId !== id) {
						write({ presets: remaining, activeId: state.activeId });
						return;
					}
					const next = latestModifiedPreset(remaining);
					if (next) deps.replace(next.settings);
					write({ presets: remaining, activeId: next?.id ?? null });
				},
			},
		}),
	);

	function write(next: ReadingPresetsState): void {
		deps.persist(next);
		provider.setState(next);
	}

	return provider;
}

function requirePreset(state: ReadingPresetsState, id: string): ReadingPreset {
	const preset = state.presets.find((entry) => entry.id === id);
	if (!preset) throw new KernelError("NOT_FOUND", "Reading preset not found.");
	return preset;
}

function requireFreeName(state: ReadingPresetsState, name: string, exceptId?: string): void {
	if (presetNameTaken(state.presets, name, exceptId)) {
		throw new KernelError("VALIDATION", `A reading preset named "${name.trim()}" already exists.`);
	}
}
