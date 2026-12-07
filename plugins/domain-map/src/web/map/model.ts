import type { DomainObjectSubscriber } from "@kilo-desktop/kernel";

import { DOMAIN_MAP_PLUGIN_ID } from "../../contracts";

export { DOMAIN_MAP_PLUGIN_ID };

/** Where something runs: the main process, or the window showing the map. */
export type MapProcess = "main" | "window";

/** The kernel's own owner id: it runs in every process and holds the window's mirrors. */
export const KERNEL = "kernel";

export interface PluginSummary {
	readonly id: string;
	readonly name: string;
	/** Whether it has a main-process entry, and a window entry. */
	readonly main: boolean;
	readonly web: boolean;
	/** The qualified ids in its manifest `requires`: domain objects and extension points it uses. */
	readonly requires: readonly string[];
}

export interface DomainSummary {
	readonly id: string;
	readonly owner: string;
	readonly home: "main" | "renderer";
	readonly events: readonly string[];
	readonly description?: string;
}

export interface PointSummary {
	readonly id: string;
	readonly owner: string;
	/** Where its contributions are implemented (`any` or `data` when not tied to one). */
	readonly process: string;
}

export interface ContributionSummary {
	readonly pointId: string;
	readonly pluginId: string;
}

export interface SubscriptionSummary {
	readonly process: MapProcess;
	readonly domainId: string;
	readonly subscriber: DomainObjectSubscriber;
	readonly state: boolean;
	readonly events: readonly string[];
}

export interface DomainMapInput {
	readonly plugins: readonly PluginSummary[];
	readonly domains: readonly DomainSummary[];
	readonly points: readonly PointSummary[];
	readonly contributions: readonly ContributionSummary[];
	readonly subscriptions?: readonly SubscriptionSummary[];
	/** Excluded from subscription edges so the map's own observer listeners don't draw themselves. */
	readonly selfPluginId?: string;
	readonly isProvided: (domainId: string) => boolean;
	/** Include domain objects (and their live subscriptions and mirrors). Defaults to true. */
	readonly includeDomains?: boolean;
	/** Include every resolved plugin even when it carries no shown domains or extension points. */
	readonly includeAllPlugins?: boolean;
	readonly includeUnprovided: boolean;
	readonly includePoints: boolean;
}

export interface MapDomain extends DomainSummary {
	readonly process: MapProcess;
	readonly provided: boolean;
}

/** A plugin as it runs in one process: where its domain objects, contributions, and points sit. */
export interface MapPlugin {
	readonly key: string;
	readonly pluginId: string;
	readonly process: MapProcess;
	readonly name: string;
}

/**
 * A main domain object's copy in this window: the window's kernel keeps it in
 * step with main and forwards method calls to it, so what uses a main domain
 * object from the window uses this.
 */
export interface MapMirror {
	readonly key: string;
	readonly domainId: string;
}

/** An active contribution that holds at least one live domain object subscription. */
export interface MapContribution {
	readonly key: string;
	readonly id: string;
	readonly pointId: string;
	readonly pluginId: string;
	readonly process: MapProcess;
}

/**
 * A live subscription from a domain object (or its window mirror) to the actor
 * listening to it: another domain object, a contribution, or a plugin.
 */
export interface MapUse {
	readonly key: string;
	readonly domainId: string;
	/** The domain object, or its mirror when subscribed from the window. */
	readonly source: string;
	readonly targetKind: DomainObjectSubscriber["kind"];
	/** Target actor id: domain object id, contribution key, or plugin id. */
	readonly targetId: string;
	/** Scene node key for the target: domain id, contribution key, or `<process>:<plugin>`. */
	readonly targetKey: string;
	/** Extension point id when `targetKind === "contribution"`. */
	readonly pointId?: string;
	/** Plugin that owns the subscribing actor. */
	readonly user: string;
	readonly process: MapProcess;
	readonly state: boolean;
	readonly events: readonly string[];
}

/** An extension point, on its owner's platform in the process its contributions run in. */
export interface MapPoint {
	readonly key: string;
	readonly pointId: string;
	readonly owner: string;
	readonly process: MapProcess;
}

/** A plugin contributing to a point. */
export interface MapFeed {
	readonly key: string;
	/** The contributing plugin's platform key. */
	readonly from: string;
	readonly point: string;
}

export interface DomainMap {
	readonly domains: readonly MapDomain[];
	readonly plugins: readonly MapPlugin[];
	readonly mirrors: readonly MapMirror[];
	readonly contributions: readonly MapContribution[];
	readonly uses: readonly MapUse[];
	readonly points: readonly MapPoint[];
	readonly feeds: readonly MapFeed[];
}

export const pluginKey = (process: MapProcess, pluginId: string) => `${process}:${pluginId}`;
export const mirrorKey = (domainId: string) => `mirror:${domainId}`;
export const contributionKey = (process: MapProcess, pointId: string, id: string) =>
	`${process}:contrib:${pointId}:${id}`;
const pointKey = (process: MapProcess, pointId: string) => `${process}:point:${pointId}`;

const processOf = (home: "main" | "renderer"): MapProcess => (home === "main" ? "main" : "window");
const byKey = <T extends { readonly key: string }>(a: T, b: T) => a.key.localeCompare(b.key);

/**
 * The map's model, built from live kernel subscriptions: domain objects in
 * their home process on their owner's platform; subscription arcs directly to
 * the listening domain object, contribution node, or plugin platform (through
 * the window mirror when a window actor listens to a main domain object); and
 * extension points with feeds from each plugin contributing to them.
 */
export function buildDomainMap(input: DomainMapInput): DomainMap {
	const runsIn = new Map<string, { main: boolean; window: boolean }>([
		[KERNEL, { main: true, window: true }],
	]);
	const names = new Map<string, string>([[KERNEL, "Kernel"]]);
	for (const plugin of input.plugins) {
		runsIn.set(plugin.id, { main: plugin.main, window: plugin.web });
		names.set(plugin.id, plugin.name);
	}
	const runs = (pluginId: string, process: MapProcess) =>
		process === "main" ? runsIn.get(pluginId)?.main : runsIn.get(pluginId)?.window;

	const includeDomains = input.includeDomains ?? true;
	const domains: MapDomain[] = includeDomains
		? input.domains
				.map((domain) => ({
					...domain,
					process: processOf(domain.home),
					provided: input.isProvided(domain.id),
				}))
				.filter((domain) => domain.provided || input.includeUnprovided)
				.sort((a, b) => a.process.localeCompare(b.process) || a.id.localeCompare(b.id))
		: [];
	const byId = new Map(domains.map((domain) => [domain.id, domain]));

	const plugins = new Map<string, MapPlugin>();
	const place = (process: MapProcess, pluginId: string) => {
		const key = pluginKey(process, pluginId);
		if (!plugins.has(key)) {
			plugins.set(key, { key, pluginId, process, name: names.get(pluginId) ?? pluginId });
		}
		return key;
	};
	for (const domain of domains) place(domain.process, domain.owner);

	const usesByKey = new Map<string, MapUse>();
	const contributions = new Map<string, MapContribution>();
	const mirrored = new Set<string>();

	const selfPluginId = input.selfPluginId ?? DOMAIN_MAP_PLUGIN_ID;
	for (const { process, domainId, subscriber, state, events } of input.subscriptions ?? []) {
		if (subscriber.pluginId === selfPluginId) continue;
		const domain = byId.get(domainId);
		if (!domain) continue;
		if (domain.process === "window" && process === "main") continue;
		const viaMirror = domain.process === "main" && process === "window";
		if (viaMirror) mirrored.add(domain.id);
		place(process, subscriber.pluginId);

		let targetKey: string;
		if (subscriber.kind === "domain-object") {
			targetKey = subscriber.id;
		} else if (subscriber.kind === "contribution") {
			targetKey = contributionKey(process, subscriber.pointId, subscriber.id);
			if (!contributions.has(targetKey)) {
				contributions.set(targetKey, {
					key: targetKey,
					id: subscriber.id,
					pointId: subscriber.pointId,
					pluginId: subscriber.pluginId,
					process,
				});
			}
		} else {
			targetKey = pluginKey(process, subscriber.pluginId);
		}

		const key = `use:${process}:${subscriber.kind}:${targetKey}<${domain.id}`;
		const existing = usesByKey.get(key);
		if (existing) {
			usesByKey.set(key, {
				...existing,
				state: existing.state || state,
				events: [...new Set([...existing.events, ...events])].sort(),
			});
			continue;
		}
		usesByKey.set(key, {
			key,
			domainId: domain.id,
			source: viaMirror ? mirrorKey(domain.id) : domain.id,
			targetKind: subscriber.kind,
			targetId: subscriber.id,
			targetKey,
			...(subscriber.kind === "contribution" ? { pointId: subscriber.pointId } : {}),
			user: subscriber.pluginId,
			process,
			state,
			events: [...events].sort(),
		});
	}
	if (mirrored.size > 0) place("window", KERNEL);

	const points: MapPoint[] = [];
	const feeds: MapFeed[] = [];
	if (input.includePoints) {
		for (const point of input.points) {
			const process: MapProcess =
				point.process === "renderer"
					? "window"
					: point.process === "main"
						? "main"
						: runs(point.owner, "main")
							? "main"
							: "window";
			const key = pointKey(process, point.id);
			place(process, point.owner);
			points.push({ key, pointId: point.id, owner: point.owner, process });
			for (const contribution of input.contributions) {
				if (contribution.pointId !== point.id) continue;
				const from = runs(contribution.pluginId, process)
					? process
					: process === "main"
						? "window"
						: "main";
				const fromKey = place(from, contribution.pluginId);
				feeds.push({ key: `feed:${fromKey}>${key}`, from: fromKey, point: key });
			}
		}
	}

	if (input.includeAllPlugins) {
		place("main", KERNEL);
		place("window", KERNEL);
		for (const plugin of input.plugins) {
			if (plugin.main) place("main", plugin.id);
			if (plugin.web) place("window", plugin.id);
		}
	}

	return {
		domains,
		plugins: [...plugins.values()].sort(
			(a, b) =>
				a.process.localeCompare(b.process) ||
				Number(b.pluginId === KERNEL) - Number(a.pluginId === KERNEL) ||
				a.pluginId.localeCompare(b.pluginId),
		),
		mirrors: [...mirrored].sort().map((domainId) => ({ key: mirrorKey(domainId), domainId })),
		contributions: [...contributions.values()].sort(byKey),
		uses: [...usesByKey.values()].sort(byKey),
		points: points.sort(byKey),
		feeds: [...new Map(feeds.map((feed) => [feed.key, feed])).values()].sort(byKey),
	};
}

/** How something a domain object did travels: to matching subscribers beside it, and into this window's mirror and on. */
export interface Delivery {
	readonly direct: MapUse[];
	readonly mirror: MapMirror | null;
	readonly relayed: MapUse[];
}

export type DeliverySignal =
	| { readonly kind: "state" }
	| { readonly kind: "event"; readonly event: string };

function matchesActivity(use: MapUse, activity?: DeliverySignal): boolean {
	if (!activity) return true;
	if (activity.kind === "state") return use.state;
	return use.events.includes(activity.event);
}

export function deliveryOf(map: DomainMap, domainId: string, activity?: DeliverySignal): Delivery {
	const uses = map.uses.filter(
		(use) => use.domainId === domainId && matchesActivity(use, activity),
	);
	const relayed = uses.filter((use) => use.source !== domainId);
	return {
		direct: uses.filter((use) => use.source === domainId),
		mirror:
			relayed.length > 0
				? (map.mirrors.find((mirror) => mirror.domainId === domainId) ?? null)
				: null,
		relayed,
	};
}

/** Readable label for a subscribing actor. */
export function formatSubscriber(use: Pick<MapUse, "targetKind" | "targetId">): string {
	if (use.targetKind === "domain-object") return use.targetId;
	if (use.targetKind === "contribution") return `${use.targetId} (contribution)`;
	return `${use.targetId} (plugin)`;
}

/** Readable summary of what a subscription listens to (`state` and/or event names). */
export function formatSignals(use: Pick<MapUse, "state" | "events">): string {
	const parts: string[] = [];
	if (use.state) parts.push("state");
	parts.push(...use.events);
	return parts.length > 0 ? parts.join(", ") : "none";
}

/** Live subscriptions on a domain object. */
export function subscriptionsOf(map: DomainMap, domainId: string): MapUse[] {
	return map.uses.filter((use) => use.domainId === domainId);
}

/** Unique subscriber labels listening to a domain object. */
export function usersOf(map: DomainMap, domainId: string): string[] {
	return [...new Set(subscriptionsOf(map, domainId).map(formatSubscriber))];
}
