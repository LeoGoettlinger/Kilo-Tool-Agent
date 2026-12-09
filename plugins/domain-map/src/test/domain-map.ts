import { expect } from "vitest";
import { page } from "vitest/browser";
import { z } from "zod";

import { defineDomainObject, type DomainObjectProvider } from "@kilo-desktop/kernel";
import { testManifest } from "@kilo-desktop/kernel/testing";
import { contributor, renderShell, type GuestPlugin } from "@kilo-desktop/plugin-shell/testing";

import manifest from "../../plugin.json";
import { DOMAIN_MAP_DEFINITIONS } from "../contracts";
import { domainMapWebEntry } from "../web";
import { DOMAIN_MAP_VISIBLE_STORAGE_KEY, domainMapVisibility } from "../web/visibility";

export const domainMap: GuestPlugin = {
	manifest,
	definitions: DOMAIN_MAP_DEFINITIONS,
	web: domainMapWebEntry,
};

/** Declares the `developer` flag and Developer settings category, as kilo.developer does in the app. */
export const developerFlag = contributor("kilo.developer", {
	"kernel/flag": [{ id: "developer", description: "Developer tools.", default: false }],
	"kilo.shell/settings-category": [{ id: "developer", title: "Developer", priority: 100 }],
});

export const Clock = defineDomainObject({
	id: "acme.ticker/clock",
	home: "main",
	description: "Ticks when told to.",
	state: z.object({ ticks: z.number() }),
	events: { tick: z.object({ ticks: z.number() }) },
});

/**
 * A main plugin owning the clock, a handle to make it tick from the test, and
 * `seenInWindow(ticks)`, which resolves once the clock's mirror in the window
 * has emitted that tick (so whatever the map does with it has happened).
 */
export function ticker() {
	let provider: DomainObjectProvider<typeof Clock> | undefined;
	let seen = 0;
	const waiters = new Set<{ readonly ticks: number; readonly resolve: () => void }>();
	const plugin: GuestPlugin = {
		manifest: testManifest("acme.ticker", { domainObjects: [{ id: "clock", home: "main" }] }),
		definitions: { domainObjects: [Clock] },
		main: {
			register: (sdk) => {
				provider = sdk.domainObjects.provide(Clock, () => ({
					initialState: { ticks: 0 },
					methods: {},
				}));
			},
		},
		web: {
			register: (sdk) => {
				sdk.domainObjects.track(Clock, {
					added: (handle) =>
						handle.on("tick", ({ ticks }) => {
							seen = Math.max(seen, ticks);
							for (const waiter of waiters) {
								if (waiter.ticks > seen) continue;
								waiters.delete(waiter);
								waiter.resolve();
							}
						}),
					removed: () => {},
				});
			},
		},
	};
	const tick = () => {
		const ticks = provider!.state.ticks + 1;
		provider!.setState({ ticks });
		provider!.emit("tick", { ticks });
	};
	const seenInWindow = (ticks: number) =>
		ticks <= seen
			? Promise.resolve()
			: new Promise<void>((resolve) => waiters.add({ ticks, resolve }));
	return { plugin, tick, seenInWindow };
}

export const Chime = defineDomainObject({
	id: "acme.chime/chime",
	home: "main",
	state: z.object({ chimes: z.number() }),
});

/** A main plugin whose domain object listens directly to the clock via the active factory form. */
export const chime: GuestPlugin = {
	manifest: testManifest("acme.chime", {
		requires: { "acme.ticker/clock": "optional" },
		domainObjects: [{ id: "chime", home: "main" }],
	}),
	definitions: { domainObjects: [Chime] },
	main: {
		register: (sdk) => {
			sdk.domainObjects.provide(Chime, (ctx) => ({
				initialState: { chimes: 0 },
				methods: {},
				start() {
					ctx.domainObjects.track(Clock, {
						added: (handle) => {
							handle.on("tick", ({ ticks }) => ctx.setState({ chimes: ticks }));
						},
						removed: () => {},
					});
				},
			}));
		},
	},
};

/** A window-only plugin that actively listens to the clock's tick event and state. */
export const listener: GuestPlugin = contributor(
	"acme.listener",
	{},
	(sdk) => {
		sdk.domainObjects.track(Clock, {
			added: (handle) => {
				handle.subscribe(() => {});
				handle.on("tick", () => {});
			},
			removed: () => {},
		});
	},
	{
		requires: { "acme.ticker/clock": "optional" },
	},
);

export const PANEL = "right-sidebar-panel-kilo.domain-map/domain-map";

/** Resets persisted Domain Map visibility back to its default (hidden). */
export function resetDomainMapVisibility(): void {
	localStorage.removeItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY);
	domainMapVisibility.load();
}

/** Boots the shell with the map enabled (flag on + opted in) and opens it from the right sidebar's rail. */
export async function openDomainMap(plugins: readonly GuestPlugin[]) {
	await page.viewport(1600, 1000);
	const host = await renderShell([developerFlag, domainMap, ...plugins], {
		flags: { developer: true },
	});
	domainMapVisibility.set(true);
	await page.getByTestId(PANEL).click();
	await expect.element(page.getByTestId("domain-map-panel")).toBeVisible();
	return host;
}
