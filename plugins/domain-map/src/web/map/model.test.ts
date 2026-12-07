import { describe, expect, it } from "vitest";

import { buildDomainMap, deliveryOf, DOMAIN_MAP_PLUGIN_ID, type DomainMapInput } from "./model";

const sessions = {
	id: "kilo.sessions/session",
	owner: "kilo.sessions",
	home: "main" as const,
	events: ["opened", "deleted"],
};
const gitPrs = {
	id: "kilo.git/pull-requests" as const,
	owner: "kilo.git",
	home: "main" as const,
	events: [],
};
const theme = {
	id: "kilo.shell/theme",
	owner: "kilo.shell",
	home: "renderer" as const,
	events: [],
};
const idle = { id: "kilo.git/status", owner: "kilo.git", home: "main" as const, events: [] };

const plugin = (id: string, main: boolean, web: boolean, requires: string[] = []) => ({
	id,
	name: id.replace("kilo.", ""),
	main,
	web,
	requires,
});

function input(overrides: Partial<DomainMapInput> = {}): DomainMapInput {
	return {
		plugins: [
			plugin("kilo.sessions", true, true),
			plugin("kilo.shell", true, true),
			plugin("kilo.git", true, true, ["kilo.sessions/session"]),
			plugin("kilo.workbench", false, true, [
				"kilo.sessions/session",
				"kilo.shell/theme",
				"kilo.shell/main",
			]),
			plugin("kilo.chat", false, true, ["kilo.shell/main"]),
		],
		domains: [sessions, gitPrs, theme, idle],
		points: [{ id: "kilo.shell/main", owner: "kilo.shell", process: "renderer" }],
		contributions: [{ pointId: "kilo.shell/main", pluginId: "kilo.workbench" }],
		subscriptions: [
			{
				process: "main",
				domainId: sessions.id,
				subscriber: { kind: "domain-object", id: gitPrs.id, pluginId: "kilo.git" },
				state: true,
				events: ["opened"],
			},
			{
				process: "window",
				domainId: sessions.id,
				subscriber: {
					kind: "contribution",
					id: "kilo.workbench/main",
					pointId: "kilo.shell/main",
					pluginId: "kilo.workbench",
				},
				state: true,
				events: [],
			},
			{
				process: "window",
				domainId: theme.id,
				subscriber: { kind: "plugin", id: "kilo.workbench", pluginId: "kilo.workbench" },
				state: true,
				events: [],
			},
			{
				process: "window",
				domainId: sessions.id,
				subscriber: {
					kind: "contribution",
					id: `${DOMAIN_MAP_PLUGIN_ID}/domain-map`,
					pointId: "kilo.shell/panel",
					pluginId: DOMAIN_MAP_PLUGIN_ID,
				},
				state: true,
				events: ["opened"],
			},
		],
		isProvided: (id) => id !== idle.id,
		includeUnprovided: false,
		includePoints: true,
		...overrides,
	};
}

describe("buildDomainMap", () => {
	it("puts each provided domain object on its owner, in its home process", () => {
		const map = buildDomainMap(input());

		expect(map.domains.map((d) => [d.id, d.process])).toEqual([
			["kilo.git/pull-requests", "main"],
			["kilo.sessions/session", "main"],
			["kilo.shell/theme", "window"],
		]);
	});

	it("keeps domain objects nobody provides only when asked", () => {
		expect(buildDomainMap(input({ includeUnprovided: true })).domains.map((d) => d.id)).toContain(
			idle.id,
		);
	});

	it("builds live subscriptions to domain objects, contributions, and plugins (excluding kilo.domain-map)", () => {
		const map = buildDomainMap(input());

		expect(
			map.uses.map((use) => [use.domainId, use.targetKind, use.targetId, use.process, use.source]),
		).toEqual([
			[
				"kilo.sessions/session",
				"domain-object",
				"kilo.git/pull-requests",
				"main",
				"kilo.sessions/session",
			],
			[
				"kilo.sessions/session",
				"contribution",
				"kilo.workbench/main",
				"window",
				"mirror:kilo.sessions/session",
			],
			["kilo.shell/theme", "plugin", "kilo.workbench", "window", "kilo.shell/theme"],
		]);
		expect(map.contributions).toEqual([
			{
				key: "window:contrib:kilo.shell/main:kilo.workbench/main",
				id: "kilo.workbench/main",
				pointId: "kilo.shell/main",
				pluginId: "kilo.workbench",
				process: "window",
			},
		]);
	});

	it("mirrors a main domain object into the window when a window actor subscribes to it", () => {
		const map = buildDomainMap(input());

		expect(map.mirrors).toEqual([{ key: "mirror:kilo.sessions/session", domainId: sessions.id }]);
		expect(map.plugins.map((p) => p.key)).toContain("window:kernel");
	});

	it("shows only plugins with something on them or joined to something", () => {
		const map = buildDomainMap(input({ includePoints: false }));

		expect(map.plugins.map((p) => p.key)).toEqual([
			"main:kilo.git",
			"main:kilo.sessions",
			"window:kernel",
			"window:kilo.shell",
			"window:kilo.workbench",
		]);
	});

	it("draws extension points on their owner, with a line from each contributor", () => {
		const map = buildDomainMap(input());

		expect(map.points).toEqual([
			{
				key: "window:point:kilo.shell/main",
				pointId: "kilo.shell/main",
				owner: "kilo.shell",
				process: "window",
			},
		]);
		expect(map.feeds).toEqual([
			{
				key: "feed:window:kilo.workbench>window:point:kilo.shell/main",
				from: "window:kilo.workbench",
				point: "window:point:kilo.shell/main",
			},
		]);
	});

	it("includes the kernel's own extension points like any other, and omits points when not asked", () => {
		const withKernel = buildDomainMap(
			input({
				points: [
					{ id: "kernel/command", owner: "kernel", process: "any" },
					{ id: "kernel/root", owner: "kernel", process: "renderer" },
				],
				contributions: [
					{ pointId: "kernel/command", pluginId: "kilo.chat" },
					{ pointId: "kernel/root", pluginId: "kilo.shell" },
				],
			}),
		);
		expect(withKernel.points).toEqual([
			{
				key: "main:point:kernel/command",
				pointId: "kernel/command",
				owner: "kernel",
				process: "main",
			},
			{
				key: "window:point:kernel/root",
				pointId: "kernel/root",
				owner: "kernel",
				process: "window",
			},
		]);
		expect(withKernel.feeds).toEqual([
			{
				key: "feed:window:kilo.chat>main:point:kernel/command",
				from: "window:kilo.chat",
				point: "main:point:kernel/command",
			},
			{
				key: "feed:window:kilo.shell>window:point:kernel/root",
				from: "window:kilo.shell",
				point: "window:point:kernel/root",
			},
		]);
		expect(withKernel.plugins.map((p) => p.key)).toContain("main:kernel");
		expect(withKernel.plugins.map((p) => p.key)).toContain("window:kernel");

		const withoutPoints = buildDomainMap(
			input({
				points: [{ id: "kernel/command", owner: "kernel", process: "any" }],
				contributions: [{ pointId: "kernel/command", pluginId: "kilo.chat" }],
				includePoints: false,
			}),
		);
		expect(withoutPoints.points).toEqual([]);
		expect(withoutPoints.feeds).toEqual([]);
	});

	it("excludes self-subscriptions for the active plugin id", () => {
		const map = buildDomainMap(
			input({
				selfPluginId: "acme.domain-map",
				subscriptions: [
					{
						process: "window",
						domainId: sessions.id,
						subscriber: {
							kind: "contribution",
							id: "acme.domain-map/domain-map",
							pointId: "kilo.shell/right-sidebar-panel",
							pluginId: "acme.domain-map",
						},
						state: true,
						events: ["opened"],
					},
				],
			}),
		);
		expect(map.uses).toEqual([]);
		expect(map.mirrors).toEqual([]);
		expect(map.contributions).toEqual([]);
	});

	it("omits domain objects (even unprovided), mirrors, and subscriptions when includeDomains is false, while keeping extension points and their plugins", () => {
		const map = buildDomainMap(
			input({
				includeDomains: false,
				includeUnprovided: true,
				includePoints: true,
			}),
		);

		expect(map.domains).toEqual([]);
		expect(map.mirrors).toEqual([]);
		expect(map.contributions).toEqual([]);
		expect(map.uses).toEqual([]);
		expect(map.points).toEqual([
			{
				key: "window:point:kilo.shell/main",
				pointId: "kilo.shell/main",
				owner: "kilo.shell",
				process: "window",
			},
		]);
		expect(map.feeds).toEqual([
			{
				key: "feed:window:kilo.workbench>window:point:kilo.shell/main",
				from: "window:kilo.workbench",
				point: "window:point:kilo.shell/main",
			},
		]);
		expect(map.plugins.map((p) => p.key)).toEqual(["window:kilo.shell", "window:kilo.workbench"]);
	});

	it("places all resolved plugins in their processes when includeAllPlugins is true and domains/points are off", () => {
		const map = buildDomainMap(
			input({
				includeDomains: false,
				includePoints: false,
				includeAllPlugins: true,
			}),
		);

		expect(map.domains).toEqual([]);
		expect(map.points).toEqual([]);
		expect(map.plugins.map((p) => p.key)).toEqual([
			"main:kernel",
			"main:kilo.git",
			"main:kilo.sessions",
			"main:kilo.shell",
			"window:kernel",
			"window:kilo.chat",
			"window:kilo.git",
			"window:kilo.sessions",
			"window:kilo.shell",
			"window:kilo.workbench",
		]);
	});
});

describe("deliveryOf", () => {
	const map = buildDomainMap(input());

	it("routes state changes to state subscribers, through the mirror for window subscribers", () => {
		const delivery = deliveryOf(map, sessions.id, { kind: "state" });

		expect(delivery.direct.map((use) => use.targetId)).toEqual(["kilo.git/pull-requests"]);
		expect(delivery.mirror?.domainId).toBe(sessions.id);
		expect(delivery.relayed.map((use) => use.targetId)).toEqual(["kilo.workbench/main"]);
	});

	it("routes an event only to subscribers listening for that event and skips the mirror when none in the window match", () => {
		const opened = deliveryOf(map, sessions.id, { kind: "event", event: "opened" });
		expect(opened.direct.map((use) => use.targetId)).toEqual(["kilo.git/pull-requests"]);
		expect(opened.mirror).toBeNull();
		expect(opened.relayed).toEqual([]);

		const deleted = deliveryOf(map, sessions.id, { kind: "event", event: "deleted" });
		expect(deleted.direct).toEqual([]);
		expect(deleted.mirror).toBeNull();
		expect(deleted.relayed).toEqual([]);
	});

	it("has no mirror for a window domain object", () => {
		const delivery = deliveryOf(map, theme.id, { kind: "state" });

		expect(delivery.mirror).toBeNull();
		expect(delivery.direct.map((use) => use.targetId)).toEqual(["kilo.workbench"]);
	});
});
