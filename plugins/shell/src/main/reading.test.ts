import { afterEach, describe, expect, it } from "vitest";

import {
	KernelDataCollection,
	KernelTelemetrySink,
	type TelemetryEnvelope,
} from "@kilo-desktop/kernel";
import { createMemoryStorage, testManifest } from "@kilo-desktop/kernel/testing";
import { createPluginHost, type PluginHost } from "@kilo-desktop/kernel/testing/plugin-host";
import { DEFAULT_READING_SETTINGS } from "@kilo-desktop/ui/lib/reading/settings";

import manifest from "../../plugin.json";
import { Reading, ReadingPresets, ReadingUsage, SHELL_DEFINITIONS } from "../contracts";
import { createShellMainEntry } from "./entry";

const hosts: PluginHost[] = [];

afterEach(async () => {
	for (const host of hosts.splice(0)) await host.dispose();
});

const DAY = 24 * 60 * 60_000;

async function boot(
	options: { storage?: ReturnType<typeof createMemoryStorage>; now?: () => number } = {},
) {
	const envelopes: TelemetryEnvelope[] = [];
	const storage = options.storage ?? createMemoryStorage("/data/kilo.shell");
	let presetIds = 0;
	const host = await createPluginHost(
		[
			{
				manifest,
				definitions: SHELL_DEFINITIONS,
				main: createShellMainEntry({
					reading: {
						now: options.now ?? (() => DAY * 10),
						createPresetId: () => `preset-${++presetIds}`,
					},
				}),
				web: { register: () => {} },
			},
			{
				manifest: testManifest("acme.sink", {
					contributes: { extensions: { "kernel/telemetry-sink": [{ id: "sink" }] } },
				}),
				main: {
					register: (sdk) => {
						sdk.extensions.implement(KernelTelemetrySink, "sink", {
							deliver: (envelope) => void envelopes.push(envelope),
						});
					},
				},
			},
		],
		{
			mainHostServices: (pluginId) =>
				pluginId === "kilo.shell"
					? { storage }
					: { storage: createMemoryStorage(`/m/${pluginId}`) },
		},
	);
	hosts.push(host);
	host.main.kernelSdk.domainObjects.provide(KernelDataCollection, () => ({
		initialState: { choice: true, allowed: true, installationId: "i", environment: "preview" },
		methods: { setChoice: () => {} },
	}));
	const reading = host.main.kernelSdk.domainObjects.get(Reading)!;
	const usage = host.main.kernelSdk.domainObjects.get(ReadingUsage)!;
	const presets = host.main.kernelSdk.domainObjects.get(ReadingPresets)!;
	const sent = () => envelopes.map(({ name, data }) => ({ name, data }));
	return { host, reading, usage, presets, storage, sent };
}

describe("reading preferences (main)", () => {
	it("starts from the defaults and keeps changes across restarts when no presets exist", async () => {
		const { reading, storage } = await boot();
		expect(reading.getState()).toEqual(DEFAULT_READING_SETTINGS);
		expect(reading.getState().dimOtherParagraphs).toBe(false);

		await reading.methods.update({
			background: "sepia",
			dimOtherParagraphs: true,
			font: "serif",
			columnWidth: 2,
		});
		await reading.methods.update({ textSizeStep: 2 });

		const restarted = await boot({ storage });
		expect(restarted.reading.getState()).toEqual({
			background: "sepia",
			dimOtherParagraphs: true,
			font: "serif",
			textSizeStep: 2,
			lineSpacing: 1,
			columnWidth: 2,
		});
	});

	it("keeps Dim other paragraphs off by default when upgrading from legacy stored preferences", async () => {
		const storage = createMemoryStorage("/data/kilo.shell");
		storage.saved.set("reading", {
			preferences: {
				themeId: null,
				mode: "auto",
				textSizeStep: 0,
				lineSpacing: 1,
				focus: { movesWith: "scroll", dimming: 60 },
			},
			presets: { presets: [], activeId: null, defaultId: null },
			usage: { focusVisits: 2, lastFocusEnteredAt: 100, lastFocusExit: null },
			lastSnapshotAt: null,
		});

		const { reading } = await boot({ storage });

		expect(reading.getState().dimOtherParagraphs).toBe(false);
	});

	it("resets everything to the defaults", async () => {
		const { reading } = await boot();
		await reading.methods.update({
			background: "dark",
			dimOtherParagraphs: true,
			font: "serif",
			lineSpacing: 2,
		});

		const reset = await reading.methods.reset(undefined);

		expect(reset).toEqual(DEFAULT_READING_SETTINGS);
		expect(reading.getState()).toEqual(reset);
	});

	it("rejects values out of range", async () => {
		const { reading } = await boot();

		await expect(reading.methods.update({ textSizeStep: 11 })).rejects.toThrow();
		await expect(reading.methods.update({ columnWidth: 3 as never })).rejects.toThrow();
		await expect(reading.methods.update({ background: "solarized" as never })).rejects.toThrow();
	});

	it("reports the preferences once a day, content-free", async () => {
		let now = DAY * 10;
		const storage = createMemoryStorage("/data/kilo.shell");
		const first = await boot({ storage, now: () => now });

		await expect.poll(first.sent).toEqual([
			{
				name: "Reading Preferences Snapshot",
				data: {
					background: "auto",
					dimOtherParagraphs: false,
					font: "sans",
					textSizeStep: 0,
					lineSpacing: 1,
					columnWidth: 0,
					isDefault: true,
				},
			},
		]);
		await first.host.dispose();
		hosts.splice(0);

		now += DAY / 2;
		const sameDay = await boot({ storage, now: () => now });
		// The decision is made at boot: a send would have moved this on.
		expect(storage.saved.get("reading")).toMatchObject({ lastSnapshotAt: DAY * 10 });
		expect(sameDay.sent()).toEqual([]);
	});
});

describe("reading presets (main)", () => {
	const LATE_NIGHT = {
		background: "dark",
		dimOtherParagraphs: true,
		font: "serif",
		textSizeStep: 2,
		lineSpacing: 2,
		columnWidth: 1,
	} as const;

	const DAYTIME = {
		background: "light",
		dimOtherParagraphs: false,
		font: "sans",
		textSizeStep: 0,
		lineSpacing: 1,
		columnWidth: 0,
	} as const;

	it("starts empty", async () => {
		const { presets } = await boot();
		expect(presets.getState()).toEqual({ presets: [], activeId: null });
	});

	it("saves the current settings as the active preset and materializes fallbackBackground when background is null", async () => {
		let now = 1_000;
		const { reading, presets } = await boot({ now: () => now });

		const first = await presets.methods.save({
			name: "  First preset ",
			fallbackBackground: "dark",
		});
		expect(first).toEqual({
			id: "preset-1",
			name: "First preset",
			settings: { ...DEFAULT_READING_SETTINGS, background: "dark" },
			updatedAt: 1_000,
		});
		expect(reading.getState().background).toBe("dark");
		expect(presets.getState()).toEqual({
			presets: [first],
			activeId: "preset-1",
		});

		now = 2_000;
		await reading.methods.update(LATE_NIGHT);
		const second = await presets.methods.save({ name: "Late night" });
		expect(second.updatedAt).toBe(2_000);
		expect(presets.getState().activeId).toBe("preset-2");
	});

	it("applies a preset to Reading and marks it active, keeping that selection in-session", async () => {
		let now = 1_000;
		const { reading, presets } = await boot({ now: () => now });
		await reading.methods.update(LATE_NIGHT);
		await presets.methods.save({ name: "Late night" });
		now = 2_000;
		await reading.methods.update(DAYTIME);
		await presets.methods.save({ name: "Daytime" });

		const applied = await presets.methods.apply({ id: "preset-1" });

		expect(applied).toEqual(LATE_NIGHT);
		expect(reading.getState()).toEqual(LATE_NIGHT);
		expect(presets.getState().activeId).toBe("preset-1");
	});

	it("apply(null) resets to standard settings with no preset active", async () => {
		const { reading, presets } = await boot();
		await reading.methods.update(LATE_NIGHT);
		await presets.methods.save({ name: "Late night" });

		const applied = await presets.methods.apply({ id: null });

		expect(applied).toEqual(DEFAULT_READING_SETTINGS);
		expect(reading.getState()).toEqual(DEFAULT_READING_SETTINGS);
		expect(presets.getState()).toMatchObject({ activeId: null });
	});

	it("updates a preset from the current settings and bumps updatedAt", async () => {
		let now = 1_000;
		const { reading, presets } = await boot({ now: () => now });
		await reading.methods.update(LATE_NIGHT);
		await presets.methods.save({ name: "Late night" });
		now = 5_000;
		await reading.methods.update({ textSizeStep: 3 });

		const updated = await presets.methods.update({ id: "preset-1" });

		expect(updated.settings.textSizeStep).toBe(3);
		expect(updated.updatedAt).toBe(5_000);
		expect(presets.getState().presets[0]?.settings.textSizeStep).toBe(3);
	});

	it("renames a preset, bumps updatedAt, and refuses a name another preset uses", async () => {
		let now = 1_000;
		const { presets } = await boot({ now: () => now });
		await presets.methods.save({ name: "Late night", fallbackBackground: "dark" });
		now = 2_000;
		await presets.methods.save({ name: "Daytime", fallbackBackground: "light" });

		now = 3_000;
		await presets.methods.rename({ id: "preset-1", name: "Big print" });
		await presets.methods.rename({ id: "preset-1", name: "BIG PRINT" });

		expect(presets.getState().presets.map(({ name }) => name)).toEqual(["BIG PRINT", "Daytime"]);
		expect(presets.getState().presets[0]?.updatedAt).toBe(3_000);
		await expect(presets.methods.rename({ id: "preset-1", name: "daytime" })).rejects.toThrow(
			/already exists/,
		);
		await expect(presets.methods.save({ name: "Daytime" })).rejects.toThrow(/already exists/);
		await expect(presets.methods.save({ name: "   " })).rejects.toThrow();
		await expect(presets.methods.save({ name: "x".repeat(101) })).rejects.toThrow();
	});

	it("removing the active preset falls back to the next most recently modified preset, or clears activeId when none remain", async () => {
		let now = 1_000;
		const { reading, presets } = await boot({ now: () => now });
		await reading.methods.update(DAYTIME);
		await presets.methods.save({ name: "Daytime" });
		now = 2_000;
		await reading.methods.update(LATE_NIGHT);
		await presets.methods.save({ name: "Late night" });

		await presets.methods.remove({ id: "preset-2" });
		expect(presets.getState().activeId).toBe("preset-1");
		expect(reading.getState()).toEqual(DAYTIME);

		await presets.methods.remove({ id: "preset-1" });
		expect(presets.getState()).toEqual({ presets: [], activeId: null });
		expect(reading.getState()).toEqual(DAYTIME);
		await expect(presets.methods.apply({ id: "preset-1" })).rejects.toThrow(/not found/);
	});

	it("refuses more than 100 presets", async () => {
		const { presets } = await boot();
		for (let index = 0; index < 100; index++) {
			await presets.methods.save({ name: `P${index}`, fallbackBackground: "dark" });
		}

		await expect(presets.methods.save({ name: "One more" })).rejects.toThrow(/up to 100/);
	});

	it("opens with the most recently modified preset as the default on launch", async () => {
		let now = 1_000;
		const storage = createMemoryStorage("/data/kilo.shell");
		const first = await boot({ storage, now: () => now });
		await first.reading.methods.update(LATE_NIGHT);
		await first.presets.methods.save({ name: "Late night" });
		now = 2_000;
		await first.reading.methods.update(DAYTIME);
		await first.presets.methods.save({ name: "Daytime" });
		// Now update Late night at t=3000 so Late night becomes last modified, then switch to Daytime in-session
		now = 3_000;
		await first.presets.methods.apply({ id: "preset-1" });
		await first.reading.methods.update({ textSizeStep: 4 });
		await first.presets.methods.update({ id: "preset-1" });
		await first.presets.methods.apply({ id: "preset-2" });

		const restarted = await boot({ storage, now: () => now });

		expect(restarted.presets.getState().activeId).toBe("preset-1");
		expect(restarted.reading.getState()).toEqual({ ...LATE_NIGHT, textSizeStep: 4 });
	});

	it("ignores corrupt stored presets", async () => {
		const storage = createMemoryStorage("/data/kilo.shell");
		const first = await boot({ storage });
		await first.reading.methods.update({ textSizeStep: 4 });
		await first.host.dispose();
		hosts.splice(0);
		storage.saved.set("reading", {
			...storage.saved.get("reading"),
			presets: { presets: [{ id: 3 }, "junk"], activeId: "gone" },
		});

		const restarted = await boot({ storage });

		expect(restarted.presets.getState()).toEqual({ presets: [], activeId: null });
		expect(restarted.reading.getState().textSizeStep).toBe(4);
	});

	it("starts without writing: stored values it can't use stay on disk, and a write failure can't stop it", async () => {
		const storage = createMemoryStorage("/data/kilo.shell");
		const first = await boot({ storage });
		await first.reading.methods.update(LATE_NIGHT);
		await first.presets.methods.save({ name: "Late night" });
		await first.reading.methods.update({ textSizeStep: 5 });
		await first.host.dispose();
		hosts.splice(0);
		const presets = (storage.saved.get("reading") as { presets: { presets: unknown[] } }).presets;
		presets.presets.push({ id: "from-a-newer-version", name: 7 });
		const stored = structuredClone(storage.saved.get("reading"));
		const kv = storage.kv.bind(storage);
		storage.kv = (options) => ({
			...kv(options),
			set: () => {
				throw new Error("disk full");
			},
		});

		const restarted = await boot({ storage });

		expect(restarted.reading.getState()).toEqual(LATE_NIGHT);
		expect(restarted.presets.getState().activeId).toBe("preset-1");
		expect(storage.saved.get("reading")).toEqual(stored);
	});
});

describe("reading usage (main)", () => {
	it("falls back field by field when stored usage is damaged", async () => {
		const storage = createMemoryStorage("/data/kilo.shell");
		storage.saved.set("reading", {
			usage: { focusVisits: "3", lastFocusEnteredAt: 2_000, lastFocusExit: { at: "yesterday" } },
		});

		const { usage } = await boot({ storage });

		expect(usage.getState()).toEqual({
			focusVisits: 0,
			lastFocusEnteredAt: 2_000,
			lastFocusExit: null,
		});
	});

	it("skips the daily snapshot when its write fails, without throwing", async () => {
		const storage = createMemoryStorage("/data/kilo.shell");
		const kv = storage.kv.bind(storage);
		storage.kv = (options) => {
			const store = kv(options);
			return {
				...store,
				set: (patch) => {
					if ("lastSnapshotAt" in patch) throw new Error("disk full");
					return store.set(patch);
				},
			};
		};

		const { sent } = await boot({ storage });

		expect(sent()).toEqual([]);
	});

	it("counts Focus visits and remembers the last exit", async () => {
		let now = 1_000;
		const { usage } = await boot({ now: () => now });

		expect(await usage.methods.recordFocusEntered(undefined)).toEqual({
			focusVisits: 0,
			lastFocusEnteredAt: null,
			lastFocusExit: null,
		});
		now = 5_000;
		await usage.methods.recordFocusExited(undefined);
		now = 9_000;
		const before = await usage.methods.recordFocusEntered(undefined);

		expect(before).toEqual({
			focusVisits: 1,
			lastFocusEnteredAt: 1_000,
			lastFocusExit: { at: 5_000 },
		});
		expect(usage.getState().focusVisits).toBe(2);
		expect(usage.getState().lastFocusEnteredAt).toBe(9_000);
	});
});
