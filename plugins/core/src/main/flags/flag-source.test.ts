import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import { LaunchDarklyFlagSource } from "./flag-source";
import type { FeatureFlagEvents, FeatureFlagProvider } from "./types";

const silent = { debug() {}, info() {}, warn() {}, error() {} };

function provider(flags: Record<string, unknown>) {
	const emitter = new EventEmitter<FeatureFlagEvents>();
	return Object.assign(emitter, {
		start: async () => "complete" as const,
		getAllFlags: () => flags,
		identify: vi.fn(async () => {}),
		dispose: vi.fn(async () => {}),
	}) satisfies FeatureFlagProvider;
}

describe("LaunchDarklyFlagSource", () => {
	it("has no values until the first identify settles, then notifies", async () => {
		const ld = provider({ beta: true });
		const source = new LaunchDarklyFlagSource({ provider: ld, logger: silent });
		const listener = vi.fn();
		source.subscribe(listener);

		expect(source.values()).toBeNull();

		await source.identify({ primary: null, linked: [] });

		expect(ld.identify).toHaveBeenCalledOnce();
		expect(listener).toHaveBeenCalledOnce();
		expect(source.values()).toEqual({ beta: true });
	});

	it("serves values the SDK reports before identify, e.g. from its cache", () => {
		const ld = provider({ beta: true });
		const source = new LaunchDarklyFlagSource({ provider: ld, logger: silent });
		const listener = vi.fn();
		source.subscribe(listener);

		ld.emit("change");

		expect(listener).toHaveBeenCalledOnce();
		expect(source.values()).toEqual({ beta: true });
	});

	it("stops notifying once disposed", async () => {
		const ld = provider({});
		const source = new LaunchDarklyFlagSource({ provider: ld, logger: silent });
		const listener = vi.fn();
		source.subscribe(listener);

		await source.identify({ primary: null, linked: [] });
		listener.mockClear();
		await source.dispose();
		ld.emit("change");
		await source.identify({
			primary: { id: "u1", source: "kilo.core/kilo-account", attributes: {} },
			linked: [],
		});

		expect(listener).not.toHaveBeenCalled();
		expect(ld.dispose).toHaveBeenCalledOnce();
		expect(ld.identify).toHaveBeenCalledOnce();
	});

	it("does not mark answered when a superseded identify settles before the latest one", async () => {
		const resolvers: Array<() => void> = [];
		const ld = provider({ beta: true });
		ld.identify.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					resolvers.push(resolve);
				}),
		);
		const source = new LaunchDarklyFlagSource({ provider: ld, logger: silent });
		const listener = vi.fn();
		source.subscribe(listener);

		const first = source.identify({ primary: null, linked: [] });
		const second = source.identify({
			primary: { id: "u1", source: "kilo.core/kilo-account", attributes: {} },
			linked: [],
		});

		resolvers[0]!();
		await first;
		expect(source.values()).toBeNull();
		expect(listener).not.toHaveBeenCalled();

		resolvers[1]!();
		await second;
		expect(source.values()).toEqual({ beta: true });
		expect(listener).toHaveBeenCalledOnce();
	});
});
