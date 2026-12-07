import type { AnyDomainObject } from "./domain-object";
import type { AnyExtensionPoint } from "./extension-point";
import type { ObjectTypeDefinition } from "./object-type";
import type { PluginSdk } from "./sdk";

/**
 * A plugin entry for one process.
 *
 * - `register(sdk)` (main & renderer): fast wiring before the window opens —
 *   provide domain objects, bind contributions, register commands. Budgeted;
 *   no slow I/O. Everything registered via `sdk` (including `sdk.onDispose`) is
 *   disposed automatically when the plugin deactivates or fails to register.
 * - `start?(sdk)` (main only): non-blocking async startup work after
 *   registration and `environmentReady` settle (watchers, local servers, disk
 *   sync, network clients). Ignored in renderers.
 * - `stop?()` (main only): graceful shutdown awaited in reverse plugin
 *   dependency order (3 s per-plugin timeout) while dependencies' domain objects
 *   are still alive, before scope disposal. Ignored in renderers.
 */
export interface PluginEntry {
	register(sdk: PluginSdk): void | Promise<void>;
	start?(sdk: PluginSdk): void | Promise<void>;
	stop?(): void | Promise<void>;
}

export function definePlugin(entry: PluginEntry): PluginEntry {
	return entry;
}

/** Definitions from a plugin's contracts, available without activating it. */
export interface PluginDefinitions {
	readonly extensionPoints?: readonly AnyExtensionPoint[];
	readonly domainObjects?: readonly AnyDomainObject[];
	readonly objectTypes?: readonly ObjectTypeDefinition[];
}

export interface PluginRegistration {
	readonly manifest: unknown;
	readonly definitions?: PluginDefinitions;
	/** This process's entry; absent when the plugin has nothing to run here. */
	readonly entry?: PluginEntry;
	readonly source?: "bundled" | "external";
}
