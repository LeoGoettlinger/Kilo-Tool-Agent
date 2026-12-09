import {
	KernelDataCollection,
	mainHost,
	type DomainObjectProvider,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import {
	DEFAULT_READING_SETTINGS,
	isDefaultReadingSettings,
	normalizeReadingSettings,
	type ReadingSettings,
} from "@kilo-desktop/ui/lib/reading/settings";
import {
	EMPTY_READING_PRESETS,
	latestModifiedPreset,
	normalizeReadingPresets,
	type ReadingPresetsState,
} from "@kilo-desktop/ui/lib/reading/presets";

import { Reading, ReadingUsage, type ReadingPatch, type ReadingUsageState } from "../contracts";
import { provideReadingPresets } from "./reading-presets";
import type { TrackShellEvent } from "./telemetry";

export interface ReadingOptions {
	readonly now?: () => number;
	readonly createPresetId?: () => string;
}

const DAY_MS = 24 * 60 * 60_000;
const SNAPSHOT_CHECK_MS = 60 * 60_000;

type ReadingStore = {
	preferences: ReadingSettings;
	presets: ReadingPresetsState;
	usage: ReadingUsageState;
	/** When the last daily preferences snapshot was sent. */
	lastSnapshotAt: number | null;
};

const NO_USAGE: ReadingUsageState = {
	focusVisits: 0,
	lastFocusEnteredAt: null,
	lastFocusExit: null,
};

/**
 * Owns the reading preferences, the reading presets and the local Focus
 * visit counts in main, saved in kilo.shell's kv store (`reading`). At
 * launch the most recently modified preset, if any, replaces the saved
 * preferences before Reading is provided, so no window ever paints stale
 * settings first. Also sends the daily "Reading Preferences Snapshot": once
 * per 24 hours, only once data collection allows it (checked on start, when
 * consent changes and hourly).
 */
export function provideReading(
	sdk: PluginSdk,
	track: TrackShellEvent,
	options: ReadingOptions = {},
): void {
	const now = options.now ?? Date.now;
	const store = mainHost(sdk).storage.kv<ReadingStore>({
		defaults: {
			preferences: DEFAULT_READING_SETTINGS,
			presets: EMPTY_READING_PRESETS,
			usage: NO_USAGE,
			lastSnapshotAt: null,
		},
		namespace: "reading",
	});

	// Read only: the last-modified preset applies in memory for this launch, and a
	// stored value it can't use stays on disk untouched, so starting never
	// writes (nor fails on a full or read-only disk).
	const launch = launchState(store.get("preferences"), store.get("presets"));

	const reading: DomainObjectProvider<typeof Reading> = sdk.domainObjects.provide(
		Reading,
		(ctx) => {
			let stopConsent: (() => void) | undefined;
			const snapshot = () => {
				if (!ctx.domainObjects.get(KernelDataCollection)?.getState().allowed) return;
				const last = store.get("lastSnapshotAt");
				if (last !== null && now() - last < DAY_MS) return;
				// Best-effort reporting: a failed write (a full or read-only disk) must
				// not surface from a consent subscription or the timer.
				try {
					store.set({ lastSnapshotAt: now() });
				} catch {
					return;
				}
				const settings = reading.state;
				track("reading-preferences-snapshot", {
					background: settings.background ?? "auto",
					dimOtherParagraphs: settings.dimOtherParagraphs,
					font: settings.font,
					textSizeStep: settings.textSizeStep,
					lineSpacing: settings.lineSpacing,
					columnWidth: settings.columnWidth,
					isDefault: isDefaultReadingSettings(settings),
				});
			};
			return {
				initialState: launch.preferences,
				methods: {
					update: (patch) => save(merge(reading.state, patch)),
					reset: () => save(DEFAULT_READING_SETTINGS),
				},
				start() {
					ctx.domainObjects.track(KernelDataCollection, {
						added: (collection) => {
							stopConsent = collection.subscribe(snapshot);
							snapshot();
						},
						removed: () => {
							stopConsent?.();
							stopConsent = undefined;
						},
					});
					snapshot();
					const timer = setInterval(snapshot, SNAPSHOT_CHECK_MS);
					ctx.onDispose(() => {
						clearInterval(timer);
						stopConsent?.();
					});
				},
			};
		},
	);
	const save = (next: ReadingSettings) => {
		store.set({ preferences: next });
		reading.setState(next);
		return next;
	};

	provideReadingPresets(sdk, {
		initialState: launch.presets,
		current: () => reading.state,
		replace: save,
		persist: (presets) => store.set({ presets }),
		now,
		...(options.createPresetId ? { createId: options.createPresetId } : {}),
	});

	const usage: DomainObjectProvider<typeof ReadingUsage> = sdk.domainObjects.provide(
		ReadingUsage,
		() => ({
			initialState: normalizeUsage(store.get("usage")),
			methods: {
				recordFocusEntered: () => {
					const before = usage.state;
					saveUsage({ ...before, focusVisits: before.focusVisits + 1, lastFocusEnteredAt: now() });
					return before;
				},
				recordFocusExited: () => {
					saveUsage({ ...usage.state, lastFocusExit: { at: now() } });
				},
			},
		}),
	);
	const saveUsage = (next: ReadingUsageState) => {
		store.set({ usage: next });
		usage.setState(next);
	};
}

/**
 * What Kilo opens with: the most recently modified preset's settings, marked
 * active, when any preset exists; otherwise the stored preferences.
 */
function launchState(
	storedPreferences: unknown,
	storedPresets: unknown,
): { preferences: ReadingSettings; presets: ReadingPresetsState } {
	const presets = normalizeReadingPresets(storedPresets);
	const preferred = latestModifiedPreset(presets.presets);
	if (!preferred) return { preferences: normalizeReadingSettings(storedPreferences), presets };
	return { preferences: preferred.settings, presets: { ...presets, activeId: preferred.id } };
}

/** Stored usage, field by field: a bad field falls back rather than failing activation. */
function normalizeUsage(value: unknown): ReadingUsageState {
	const stored =
		value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
	const visits = stored.focusVisits;
	const entered = stored.lastFocusEnteredAt;
	const exit = stored.lastFocusExit as Record<string, unknown> | null | undefined;
	return {
		focusVisits: Number.isInteger(visits) && (visits as number) >= 0 ? (visits as number) : 0,
		lastFocusEnteredAt: Number.isFinite(entered) ? (entered as number) : null,
		lastFocusExit: exit && Number.isFinite(exit.at) ? { at: exit.at as number } : null,
	};
}

function merge(current: ReadingSettings, patch: ReadingPatch): ReadingSettings {
	const defined = Object.fromEntries(
		Object.entries(patch).filter(([, field]) => field !== undefined),
	);
	return normalizeReadingSettings({ ...current, ...defined });
}
