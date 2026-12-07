import { describe, expect, it } from "vitest";

import { buildDomainMap } from "./model";
import { describePicked } from "./tooltip";

const map = buildDomainMap({
	plugins: [
		{ id: "kilo.sessions", name: "Sessions", main: true, web: false, requires: [] },
		{ id: "kilo.shell", name: "Shell", main: false, web: true, requires: [] },
		{ id: "kilo.git", name: "Git", main: true, web: false, requires: ["kilo.sessions/session"] },
		{
			id: "kilo.workbench",
			name: "Workbench",
			main: false,
			web: true,
			requires: ["kilo.sessions/session"],
		},
	],
	domains: [
		{ id: "kilo.sessions/session", owner: "kilo.sessions", home: "main", events: ["opened"] },
		{ id: "kilo.git/pull-requests", owner: "kilo.git", home: "main", events: [] },
		{ id: "kilo.git/status", owner: "kilo.git", home: "main", events: [] },
	],
	points: [{ id: "kilo.shell/main", owner: "kilo.shell", process: "renderer" }],
	contributions: [{ pointId: "kilo.shell/main", pluginId: "kilo.workbench" }],
	subscriptions: [
		{
			process: "main",
			domainId: "kilo.sessions/session",
			subscriber: { kind: "domain-object", id: "kilo.git/pull-requests", pluginId: "kilo.git" },
			state: true,
			events: ["opened"],
		},
		{
			process: "window",
			domainId: "kilo.sessions/session",
			subscriber: {
				kind: "contribution",
				id: "kilo.workbench/main",
				pointId: "kilo.shell/main",
				pluginId: "kilo.workbench",
			},
			state: true,
			events: [],
		},
	],
	isProvided: (id) => id !== "kilo.git/status",
	includeUnprovided: true,
	includePoints: true,
});

describe("describePicked", () => {
	it("tells who owns a domain object, where it lives, its events and its live subscribers", () => {
		const session = map.domains.find((d) => d.id === "kilo.sessions/session")!;

		expect(describePicked(map, { kind: "domain", domain: session })).toEqual({
			title: "kilo.sessions/session",
			rows: {
				"Owned by": "kilo.sessions",
				"Lives in": "main process",
				Events: "opened",
				Subscribers: "kilo.git/pull-requests, kilo.workbench/main (contribution)",
			},
		});
	});

	it("says when a domain object isn't provided and has no subscribers", () => {
		const status = map.domains.find((d) => d.id === "kilo.git/status")!;

		expect(describePicked(map, { kind: "domain", domain: status })?.rows).toMatchObject({
			Events: "none",
			Subscribers: "none",
			Status: "not provided",
		});
	});

	it("explains a mirror and a subscribed contribution", () => {
		expect(describePicked(map, { kind: "mirror", mirror: map.mirrors[0]! })?.title).toBe(
			"Mirror of kilo.sessions/session",
		);
		expect(
			describePicked(map, { kind: "contribution", contribution: map.contributions[0]! }),
		).toEqual({
			title: "kilo.workbench/main (contribution)",
			rows: {
				"Contributes to": "kilo.shell/main",
				"Shipped by": "kilo.workbench",
				In: "this window",
				"Listens to": "kilo.sessions/session",
			},
		});
	});

	it("tells who offers a point and who contributes to it, from the point or a feed", () => {
		const fromPoint = describePicked(map, { kind: "point", point: map.points[0]! });
		const fromFeed = describePicked(map, { kind: "feed", feed: map.feeds[0]! });

		expect(fromPoint).toEqual({
			title: "kilo.shell/main (extension point)",
			rows: {
				"Offered by": "kilo.shell",
				"Contributed to by": "kilo.workbench",
				In: "this window",
			},
		});
		expect(fromFeed).toEqual(fromPoint);
	});

	it("counts a plugin's domain objects and live subscriptions, and the mirrors the window's kernel holds", () => {
		const git = map.plugins.find((p) => p.key === "main:kilo.git")!;
		const kernel = map.plugins.find((p) => p.key === "window:kernel")!;

		expect(describePicked(map, { kind: "plugin", plugin: git })?.rows).toEqual({
			Plugin: "kilo.git",
			"Runs in": "main process",
			"Domain objects": 2,
			Subscriptions: 1,
		});
		expect(describePicked(map, { kind: "plugin", plugin: kernel })?.rows).toMatchObject({
			"Mirrors held": 1,
		});
	});

	it("names a subscription actor, its signals, and whether it goes through the mirror", () => {
		const direct = map.uses.find((u) => u.user === "kilo.git")!;
		const viaMirror = map.uses.find((u) => u.user === "kilo.workbench")!;

		expect(describePicked(map, { kind: "use", use: direct })).toEqual({
			title: "kilo.git/pull-requests listens to kilo.sessions/session",
			rows: {
				"Listens to": "state, opened",
				"Shipped by": "kilo.git",
				In: "main process",
			},
		});
		expect(describePicked(map, { kind: "use", use: viaMirror })).toEqual({
			title: "kilo.workbench/main (contribution) listens to kilo.sessions/session (mirror)",
			rows: {
				"Listens to": "state",
				"Contribution to": "kilo.shell/main",
				"Shipped by": "kilo.workbench",
				In: "this window",
			},
		});
	});

	it("says nothing about a feed whose point is gone", () => {
		expect(
			describePicked(map, { kind: "feed", feed: { key: "x", from: "window:a", point: "none" } }),
		).toBeNull();
	});
});
