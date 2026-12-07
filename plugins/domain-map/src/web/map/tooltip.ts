import {
	formatSignals,
	formatSubscriber,
	KERNEL,
	pluginKey,
	usersOf,
	type DomainMap,
	type MapContribution,
	type MapDomain,
	type MapFeed,
	type MapMirror,
	type MapPlugin,
	type MapPoint,
	type MapUse,
} from "./model";

/** Something on the map a person can point at. */
export type Pickable =
	| { readonly kind: "domain"; readonly domain: MapDomain }
	| { readonly kind: "mirror"; readonly mirror: MapMirror }
	| { readonly kind: "contribution"; readonly contribution: MapContribution }
	| { readonly kind: "plugin"; readonly plugin: MapPlugin }
	| { readonly kind: "use"; readonly use: MapUse }
	| { readonly kind: "point"; readonly point: MapPoint }
	| { readonly kind: "feed"; readonly feed: MapFeed };

/** A tooltip's title and labelled rows. */
export interface Description {
	readonly title: string;
	readonly rows: Readonly<Record<string, string | number>>;
}

export function describePicked(map: DomainMap, picked: Pickable): Description | null {
	const where = (process: string) => (process === "main" ? "main process" : "this window");
	if (picked.kind === "domain") {
		const { domain } = picked;
		return {
			title: domain.id,
			rows: {
				"Owned by": domain.owner,
				"Lives in": where(domain.process),
				Events: domain.events.length ? domain.events.join(", ") : "none",
				Subscribers: usersOf(map, domain.id).join(", ") || "none",
				...(domain.provided ? {} : { Status: "not provided" }),
			},
		};
	}
	if (picked.kind === "mirror") {
		const { mirror } = picked;
		return {
			title: `Mirror of ${mirror.domainId}`,
			rows: {
				"Held by": "this window's kernel",
				"Kept in step": "state and events, from main",
				"Method calls": "forwarded to main",
			},
		};
	}
	if (picked.kind === "contribution") {
		const { contribution } = picked;
		const listening = map.uses
			.filter((use) => use.targetKind === "contribution" && use.targetKey === contribution.key)
			.map((use) => use.domainId);
		return {
			title: `${contribution.id} (contribution)`,
			rows: {
				"Contributes to": contribution.pointId,
				"Shipped by": contribution.pluginId,
				In: where(contribution.process),
				"Listens to": listening.join(", ") || "nothing",
			},
		};
	}
	if (picked.kind === "point" || picked.kind === "feed") {
		const point =
			picked.kind === "point"
				? picked.point
				: map.points.find((candidate) => candidate.key === picked.feed.point);
		if (!point) return null;
		const from = map.feeds
			.filter((feed) => feed.point === point.key)
			.map((feed) => feed.from.slice(feed.from.indexOf(":") + 1));
		return {
			title: `${point.pointId} (extension point)`,
			rows: {
				"Offered by": point.owner,
				"Contributed to by": from.join(", ") || "nobody",
				In: where(point.process),
			},
		};
	}
	if (picked.kind === "plugin") {
		const { plugin } = picked;
		const key = pluginKey(plugin.process, plugin.pluginId);
		return {
			title: plugin.name,
			rows: {
				Plugin: plugin.pluginId,
				"Runs in": where(plugin.process),
				"Domain objects": map.domains.filter((d) => pluginKey(d.process, d.owner) === key).length,
				Subscriptions: map.uses.filter((u) => pluginKey(u.process, u.user) === key).length,
				...(key === pluginKey("window", KERNEL) && map.mirrors.length > 0
					? { "Mirrors held": map.mirrors.length }
					: {}),
			},
		};
	}
	const { use } = picked;
	return {
		title: `${formatSubscriber(use)} listens to ${use.domainId}${use.source === use.domainId ? "" : " (mirror)"}`,
		rows: {
			"Listens to": formatSignals(use),
			...(use.pointId ? { "Contribution to": use.pointId } : {}),
			"Shipped by": use.user,
			In: where(use.process),
		},
	};
}
