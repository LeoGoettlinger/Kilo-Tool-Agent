import { describe, expect, it } from "vitest";

import { DEFAULT_MAP_PREFERENCES, effectiveMapPreferences, MapPreferences } from "./preferences";

describe("MapPreferences", () => {
	it("starts with only runtime, live, state changes, assembly, and plugins enabled", () => {
		expect(new MapPreferences().current).toEqual(DEFAULT_MAP_PREFERENCES);
		expect(DEFAULT_MAP_PREFERENCES).toEqual({
			showRuntime: true,
			showAssembly: true,
			live: true,
			showState: true,
			includeUnprovided: false,
			rotate: false,
			showPlugins: true,
			showPoints: false,
			showFeeds: false,
			showUses: false,
			showCopies: false,
			onlyActive: false,
			showLog: true,
			sideTab: "display",
			logWidth: 320,
		});
	});

	it("changes one preference at a time, telling listeners", () => {
		const preferences = new MapPreferences();
		const seen: boolean[] = [];
		const stop = preferences.subscribe(() => void seen.push(preferences.current.live));

		preferences.set({ live: false });
		preferences.set({ rotate: true });
		stop();
		preferences.set({ live: true });

		expect(seen).toEqual([false, false]);
		expect(preferences.current).toMatchObject({ live: true, rotate: true });
	});

	it("keeps the same snapshot when nothing changed, so React doesn't re-render", () => {
		const preferences = new MapPreferences();
		const before = preferences.current;
		let changes = 0;
		preferences.subscribe(() => void (changes += 1));

		preferences.set({ live: true });

		expect(preferences.current).toBe(before);
		expect(changes).toBe(0);
	});

	it("resets", () => {
		const preferences = new MapPreferences();
		preferences.set({ rotate: true, showState: false, showRuntime: false, showAssembly: false });

		preferences.reset();

		expect(preferences.current).toEqual(DEFAULT_MAP_PREFERENCES);
	});
});

describe("effectiveMapPreferences", () => {
	it("starts with runtime (live + state) and plugin platforms active, and other assembly features off", () => {
		expect(effectiveMapPreferences(DEFAULT_MAP_PREFERENCES)).toEqual({
			showDomains: true,
			live: true,
			showState: true,
			includeUnprovided: false,
			rotate: false,
			showPlugins: true,
			showPoints: false,
			showFeeds: false,
			showUses: false,
			showCopies: false,
			onlyActive: false,
		});
	});

	it("disables domain objects (including unprovided) and all runtime lines/traffic when runtime is off", () => {
		const effective = effectiveMapPreferences({
			...DEFAULT_MAP_PREFERENCES,
			showRuntime: false,
			showAssembly: true,
			showPoints: true,
			showFeeds: true,
			showUses: true,
			showCopies: true,
			onlyActive: true,
			live: true,
			showState: true,
			includeUnprovided: true,
		});

		expect(effective).toEqual({
			showDomains: false,
			live: false,
			showState: false,
			includeUnprovided: false,
			rotate: false,
			showPlugins: true,
			showPoints: true,
			showFeeds: true,
			showUses: false,
			showCopies: false,
			onlyActive: false,
		});
	});

	it("disables plugins, extension points, contributions, and unprovided domain objects when assembly is off", () => {
		const effective = effectiveMapPreferences({
			...DEFAULT_MAP_PREFERENCES,
			showRuntime: true,
			showAssembly: false,
			showPlugins: true,
			showPoints: true,
			showFeeds: true,
			includeUnprovided: true,
			showUses: true,
		});

		expect(effective).toMatchObject({
			showDomains: true,
			showUses: true,
			showPlugins: false,
			showPoints: false,
			showFeeds: false,
			includeUnprovided: false,
		});
	});
});
