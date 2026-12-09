import type { FlagSource, FlagValue, IdentityState, KernelLogger } from "@kilo-desktop/kernel";

import { contextFor } from "./context";
import type { FeatureFlagProvider } from "./types";

/**
 * LaunchDarkly as the kernel's flag source. The kernel calls `identify` once
 * initial plugin activation finishes and again whenever `kernel/identity`
 * changes; duplicate calls whose derived context matches the last one (e.g. a
 * refresh of the same account) are ignored. `values()` stays null until
 * LaunchDarkly has answered — the first `identify` settled, or the SDK
 * reported values (e.g. from its cache) — then reports every boolean, string
 * or number flag. Every provider failure is logged and swallowed so the kernel
 * always gets an answer.
 */
export class LaunchDarklyFlagSource implements FlagSource {
	readonly #provider: FeatureFlagProvider;
	readonly #logger: KernelLogger;
	readonly #listeners = new Set<() => void>();
	#identified: string | undefined;
	#identifySeq = 0;
	#answered = false;
	#disposed = false;

	constructor(options: { readonly provider: FeatureFlagProvider; readonly logger: KernelLogger }) {
		this.#provider = options.provider;
		this.#logger = options.logger;
		this.#provider.on("change", () => {
			this.#answered = true;
			this.#notify();
		});
	}

	values(): Readonly<Record<string, FlagValue>> | null {
		if (!this.#answered) return null;
		let all: Record<string, unknown>;
		try {
			all = this.#provider.getAllFlags();
		} catch (cause) {
			this.#logger.error("Failed to read all feature flags", cause);
			return {};
		}
		return Object.fromEntries(
			Object.entries(all).filter(([, value]) => isFlagValue(value)),
		) as Record<string, FlagValue>;
	}

	subscribe(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	async identify(identity: IdentityState): Promise<void> {
		if (this.#disposed) return;
		const context = contextFor(identity);
		const key = JSON.stringify(context);
		if (key === this.#identified) return;
		this.#identified = key;
		const seq = ++this.#identifySeq;
		try {
			await this.#provider.identify(context);
		} catch (cause) {
			this.#logger.error("Feature-flag identification failed", cause);
		}
		if (seq === this.#identifySeq && !this.#answered && !this.#disposed) {
			this.#answered = true;
			this.#notify();
		}
	}

	dispose(): Promise<void> {
		this.#disposed = true;
		this.#listeners.clear();
		this.#provider.removeAllListeners("change");
		return this.#provider.dispose();
	}

	#notify(): void {
		for (const listener of this.#listeners) listener();
	}
}

function isFlagValue(value: unknown): value is FlagValue {
	return typeof value === "boolean" || typeof value === "string" || typeof value === "number";
}
