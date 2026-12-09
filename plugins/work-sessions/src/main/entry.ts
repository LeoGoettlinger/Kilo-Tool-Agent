import { definePlugin, type PluginEntry, type PluginSdk } from "@kilo-desktop/kernel";

import {
	activateFileWatcher,
	type FileWatcherLifecycle,
	type FileWatcherOptions,
} from "./file-watcher";
import { activateKeybindings } from "./keybindings";
import { activateLayoutPresets, type LayoutPresetsOptions } from "./layout-presets";
import { activatePanes, type PanesOptions } from "./panes";
import { activateSaved, type SavedOptions } from "./saved";
import { activateSessionCleanup, type SessionCleanupOptions } from "./session-cleanup";
import { activateStorage } from "./storage";
import { activateWorkSessions, type WorkSessionsOptions } from "./work-sessions";
import { activateWorkspaces, type WorkspacesOptions } from "./workspaces";

/** Each area's dependencies, built per activation (real ones in production, fakes in tests). */
export interface WorkSessionsMainOptions {
	readonly workspaces?: (sdk: PluginSdk) => WorkspacesOptions;
	readonly fileWatcher: (sdk: PluginSdk) => FileWatcherOptions;
	readonly workSessions?: (sdk: PluginSdk) => WorkSessionsOptions;
	readonly panes?: (sdk: PluginSdk) => PanesOptions;
	readonly layoutPresets?: (sdk: PluginSdk) => LayoutPresetsOptions;
	readonly saved?: (sdk: PluginSdk) => SavedOptions;
	readonly sessionCleanup?: (sdk: PluginSdk) => SessionCleanupOptions;
}

/**
 * kilo.work-sessions in main, composed from areas that meet only through the
 * plugin's own domain objects. Order matters at activation: storage adopts
 * the predecessors' data before any area opens its kv; workspaces come
 * before what reads them (the watcher, work sessions); work sessions come
 * before panes and Saved, which drop a deleted work session's panes and items,
 * and before session cleanup, which archives or deletes them.
 */
export function createWorkSessionsMainEntry(options: WorkSessionsMainOptions): PluginEntry {
	let fileWatcher: FileWatcherLifecycle | undefined;
	return definePlugin({
		async register(sdk) {
			await activateStorage(sdk);
			await activateKeybindings(sdk);
			activateWorkspaces(sdk, options.workspaces?.(sdk));
			fileWatcher = activateFileWatcher(sdk, options.fileWatcher(sdk));
			await activateLayoutPresets(sdk, options.layoutPresets?.(sdk));
			activateWorkSessions(sdk, options.workSessions?.(sdk));
			activatePanes(sdk, options.panes?.(sdk));
			activateSaved(sdk, options.saved?.(sdk));
			activateSessionCleanup(sdk, options.sessionCleanup?.(sdk));
		},
		async start() {
			await fileWatcher?.start();
		},
		async stop() {
			const current = fileWatcher;
			fileWatcher = undefined;
			await current?.stop();
		},
	});
}
