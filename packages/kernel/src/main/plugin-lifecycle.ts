import type { Kernel } from "../kernel";
import type { PluginEntry } from "../plugin";
import type { KernelLogger } from "../sdk";

export const DEFAULT_PLUGIN_STOP_TIMEOUT_MS = 3_000;

type Phase = "booting" | "ready" | "stopping";

export interface PluginLifecycleOptions {
	readonly core: Kernel;
	readonly logger: KernelLogger;
	readonly stopTimeoutMs?: number;
}

/**
 * Coordinates the main-process `start(sdk)` and `stop()` hooks on `PluginEntry`.
 *
 * Ownership and invariants:
 * - `start(sdk)` runs non-blockingly once initial activation and the host's
 *   `environmentReady` have settled (`markReady`), and immediately when a
 *   `when`-gated plugin activates later while ready. Errors are caught and
 *   logged per plugin so one plugin never blocks or crashes another.
 * - If shutdown begins (`markStopping` / `stopAll`) before `environmentReady`
 *   settles, `markReady` becomes a no-op and `start(sdk)` never fires.
 * - `stop()` runs for every currently active (or deactivating) plugin that
 *   defines it — even if `start()` never ran or is still in flight — so plugins
 *   that initialize clients in `register()` still flush cleanly on early quit.
 * - `stop()` runs at most once per activation: concurrent or repeated callers
 *   (`stopAll`, `beforeDeactivate`, duplicate `kernel.stop()`) share the same
 *   in-flight/settled promise. Re-activating a `when`-gated plugin clears its
 *   per-activation markers so the new activation gets its own `start` and `stop`.
 * - During quit (`stopAll`), plugins stop sequentially in reverse dependency
 *   order (`discovery.plugins` reversed), each bounded by `stopTimeoutMs`, and
 *   halting further stops if the overall shutdown cap fires (`markStopTimedOut`).
 */
export class PluginLifecycle {
	readonly #core: Kernel;
	readonly #logger: KernelLogger;
	readonly #stopTimeoutMs: number;
	readonly #entries: ReadonlyMap<string, PluginEntry>;
	readonly #started = new Set<string>();
	readonly #stops = new Map<string, Promise<void>>();
	readonly #cancelTimers = new Set<() => void>();
	#phase: Phase = "booting";
	#stopTimedOut = false;

	constructor(options: PluginLifecycleOptions) {
		this.#core = options.core;
		this.#logger = options.logger;
		this.#stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_PLUGIN_STOP_TIMEOUT_MS;
		this.#entries = new Map(
			options.core.discovery.plugins.flatMap((plugin) =>
				plugin.entry ? [[plugin.manifest.id, plugin.entry]] : [],
			),
		);
		options.core.onPluginStateChange((pluginId, state) => {
			if (state !== "active") return;
			// A fresh activation gets its own start() and stop() cycle.
			this.#started.delete(pluginId);
			this.#stops.delete(pluginId);
			if (this.#phase === "ready") this.#startPlugin(pluginId);
		});
	}

	/** Fires `start(sdk)` non-blockingly for every currently active plugin. */
	markReady(): void {
		if (this.#phase !== "booting") return;
		this.#phase = "ready";
		for (const plugin of this.#core.discovery.plugins) {
			if (this.#core.pluginState(plugin.manifest.id) === "active") {
				this.#startPlugin(plugin.manifest.id);
			}
		}
	}

	/** Prevents any future `start(sdk)` calls (e.g. if `environmentReady` settles during shutdown). */
	markStopping(): void {
		this.#phase = "stopping";
	}

	/** Halts starting further plugin `stop()` hooks once the overall shutdown cap has elapsed. */
	markStopTimedOut(): void {
		this.#stopTimedOut = true;
		for (const cancel of [...this.#cancelTimers]) cancel();
		this.#cancelTimers.clear();
	}

	/**
	 * Stops one plugin at most once for its current activation, bounded by
	 * `stopTimeoutMs` with error isolation. Safe to call from both `stopAll()`
	 * and `beforeDeactivate`.
	 */
	stopPlugin(pluginId: string): Promise<void> {
		if (this.#stopTimedOut) return Promise.resolve();
		const existing = this.#stops.get(pluginId);
		if (existing) return existing;
		const entry = this.#entries.get(pluginId);
		if (!entry?.stop) return Promise.resolve();
		const state = this.#core.pluginState(pluginId);
		if (state !== "active" && state !== "deactivating") return Promise.resolve();

		const stopping = (async () => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			let cancelTimer: (() => void) | undefined;
			try {
				await Promise.race([
					Promise.resolve().then(() => entry.stop!()),
					new Promise<void>((resolve) => {
						cancelTimer = () => {
							if (timer !== undefined) clearTimeout(timer);
							timer = undefined;
							resolve();
						};
						this.#cancelTimers.add(cancelTimer);
						timer = setTimeout(() => {
							timer = undefined;
							this.#logger.warn(
								`Plugin "${pluginId}" did not stop within ${this.#stopTimeoutMs} ms.`,
							);
							resolve();
						}, this.#stopTimeoutMs);
					}),
				]);
			} catch (error) {
				this.#logger.error(`Plugin "${pluginId}" failed to stop cleanly`, error);
			} finally {
				if (cancelTimer !== undefined) this.#cancelTimers.delete(cancelTimer);
				if (timer !== undefined) clearTimeout(timer);
			}
		})();
		this.#stops.set(pluginId, stopping);
		return stopping;
	}

	/** Stops every active plugin sequentially in reverse dependency order. */
	async stopAll(): Promise<void> {
		this.#phase = "stopping";
		for (const plugin of [...this.#core.discovery.plugins].reverse()) {
			if (this.#stopTimedOut) break;
			// Plugins stop one at a time in reverse dependency order so dependents stop before dependencies.
			// react-doctor-disable-next-line react-doctor/async-await-in-loop
			await this.stopPlugin(plugin.manifest.id);
		}
	}

	#startPlugin(pluginId: string): void {
		if (this.#phase !== "ready" || this.#started.has(pluginId)) return;
		const entry = this.#entries.get(pluginId);
		if (!entry?.start) return;
		if (this.#core.pluginState(pluginId) !== "active") return;
		this.#started.add(pluginId);
		const sdk = this.#core.sdkFor(pluginId);
		void (async () => {
			try {
				await entry.start!(sdk);
			} catch (error) {
				this.#logger.error(`Plugin "${pluginId}" failed to start`, error);
			}
		})();
	}
}
