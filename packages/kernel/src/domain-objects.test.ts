import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineDomainObject, method } from "./domain-object";
import { defineExtensionPoint, implementation } from "./extension-point";
import { defineObjectType, ref } from "./object-type";
import { DisposableScope } from "./disposables";
import type { DomainObjectProvider } from "./domain-object-registry";
import { KernelError } from "./errors";
import { createKernel } from "./kernel";
import { KernelDomainObjects } from "./builtins";
import { createPluginSdk, SILENT_LOGGER, type PluginSdk } from "./sdk";
import { testPlugin } from "./test-fixtures";
import { createTestKernelPair } from "./testing";
import { createLinkedTransports } from "./transport";

const CounterItem = defineObjectType({ id: "acme.host/counter-item" });

const Counter = defineDomainObject({
	id: "acme.host/counter",
	home: "main",
	state: z.object({
		count: z.number(),
		items: z.record(z.string(), z.object({ name: z.string() })),
	}),
	methods: {
		increment: method(z.object({ by: z.number() }), z.object({ count: z.number() })),
		whoami: method(z.undefined(), z.string()),
		whichWindow: method(z.undefined(), z.string()),
		fail: method(z.object({ expected: z.boolean() }), z.undefined()),
	},
	events: { bumped: z.object({ count: z.number() }) },
	lookup: (state, key) => state.items[key],
	objectType: CounterItem,
});

const Guarded = defineDomainObject({
	id: "acme.host/guarded",
	home: "main",
	state: z.object({}),
	methods: { touch: method(z.undefined(), z.literal("ok")) },
	permission: "windows",
});

const Clipboard = defineDomainObject({
	id: "acme.host/clipboard",
	home: "main",
	state: z.object({}),
	methods: { read: method(z.undefined(), z.string()) },
	permission: "clipboard",
});

const Vault = defineDomainObject({
	id: "acme.host/vault",
	home: "main",
	state: z.object({}),
	methods: { reveal: method(z.undefined(), z.string()) },
	homeCallersOnly: true,
});

function provideCounter(sdk: PluginSdk): DomainObjectProvider<typeof Counter> {
	const provider: DomainObjectProvider<typeof Counter> = sdk.domainObjects.provide(Counter, () => ({
		initialState: { count: 0, items: { a: { name: "Alpha" } } },
		methods: {
			increment: ({ by }): { count: number } => {
				provider.update((state) => ({ ...state, count: state.count + by }));
				provider.emit("bumped", { count: provider.state.count });
				return { count: provider.state.count };
			},
			whoami: (_input, caller) => `${caller.pluginId} (${caller.process})`,
			whichWindow: (_input, caller) => caller.windowId ?? "none",
			fail: ({ expected }) => {
				if (expected) throw new KernelError("NOT_FOUND", "Nothing here.");
				throw new Error("secret internals");
			},
		},
	}));
	sdk.domainObjects.provide(Guarded, () => ({
		initialState: {},
		methods: { touch: () => "ok" as const },
	}));
	sdk.domainObjects.provide(Clipboard, () => ({
		initialState: {},
		methods: { read: () => "copied" },
	}));
	sdk.domainObjects.provide(Vault, () => ({
		initialState: {},
		methods: { reveal: () => "secret" },
	}));
	return provider;
}

const hostManifest = {
	domainObjects: [
		{ id: "counter", home: "main", objectType: "acme.host/counter-item" },
		{ id: "guarded", home: "main" },
		{ id: "clipboard", home: "main" },
		{ id: "vault", home: "main" },
	],
	objectTypes: [{ id: "counter-item" }],
};

function host(activate: (sdk: PluginSdk) => void = provideCounter) {
	return testPlugin("acme.host", {
		manifest: hostManifest,
		definitions: {
			domainObjects: [Counter, Guarded, Clipboard, Vault],
			objectTypes: [CounterItem],
		},
		entry: { register: activate },
	});
}

function guest(id: string, manifest: Record<string, unknown> = {}) {
	return testPlugin(id, { manifest, entry: { register: () => {} } });
}

describe("domain registry — in process", () => {
	it("returns null until the domain is provided, then a live handle", async () => {
		const kernel = createKernel({
			process: "main",
			registrations: [host(() => {}), guest("acme.guest")],
		});
		await kernel.activate();
		const guestSdk = kernel.sdkFor("acme.guest");
		const added: string[] = [];
		guestSdk.domainObjects.track(Counter, {
			added: (handle) => void added.push(handle.id),
			removed: () => {},
		});
		expect(guestSdk.domainObjects.get(Counter)).toBeNull();

		provideCounter(kernel.sdkFor("acme.host"));

		expect(guestSdk.domainObjects.get(Counter)?.getState().count).toBe(0);
		expect(added).toEqual(["acme.host/counter"]);
	});

	it("only lets the owner provide, and only once", async () => {
		const kernel = createKernel({ process: "main", registrations: [host(), guest("acme.guest")] });
		await kernel.activate();

		expect(() =>
			kernel.sdkFor("acme.guest").domainObjects.provide(Counter, () => ({
				initialState: { count: 0, items: {} },
				methods: {} as never,
			})),
		).toThrow(/owned by/);
		expect(() => provideCounter(kernel.sdkFor("acme.host"))).toThrow(/already provided/);
	});

	it("exposes state, methods with caller identity, events and lookup", async () => {
		const kernel = createKernel({ process: "main", registrations: [host(), guest("acme.guest")] });
		await kernel.activate();
		const counter = kernel.sdkFor("acme.guest").domainObjects.get(Counter)!;
		const seen: number[] = [];
		const bumps: number[] = [];
		counter.subscribe((state) => void seen.push(state.count));
		counter.on("bumped", ({ count }) => void bumps.push(count));

		await expect(counter.methods.increment({ by: 2 })).resolves.toEqual({ count: 2 });
		await expect(counter.methods.whoami(undefined)).resolves.toBe("acme.guest (main)");

		expect(seen).toEqual([2]);
		expect(bumps).toEqual([2]);
		expect(counter.lookup("a")).toEqual({ name: "Alpha" });
		expect(counter.lookup("zzz")).toBeNull();
	});

	it("hands out the same method function on every read, so React can memoize on it", async () => {
		const kernel = createKernel({ process: "main", registrations: [host(), guest("acme.guest")] });
		await kernel.activate();
		const counter = kernel.sdkFor("acme.guest").domainObjects.get(Counter)!;

		expect(counter.methods.increment).toBe(counter.methods.increment);
	});

	it("resolves a reference through the collection that owns its object type", async () => {
		const kernel = createKernel({ process: "main", registrations: [host(), guest("acme.guest")] });
		await kernel.activate();
		const sdk = kernel.sdkFor("acme.guest");

		expect(sdk.domainObjects.resolve(ref(CounterItem, "a"))).toEqual({ name: "Alpha" });
		expect(sdk.domainObjects.resolve(ref(CounterItem, "zzz"))).toBeNull();
		expect(sdk.domainObjects.resolve({ type: "acme.host/unknown", id: "a" })).toBeNull();
	});

	it("keeps notifying other listeners, and the provider's call succeeds, when a listener throws", async () => {
		const kernel = createKernel({
			process: "main",
			registrations: [host(), guest("acme.guest"), guest("acme.other")],
		});
		await kernel.activate();
		const broken = kernel.sdkFor("acme.guest").domainObjects.get(Counter)!;
		const counter = kernel.sdkFor("acme.other").domainObjects.get(Counter)!;
		const bumps: number[] = [];
		const seen: number[] = [];
		broken.on("bumped", () => {
			throw new Error("listener bug");
		});
		broken.subscribe(() => {
			throw new Error("listener bug");
		});
		counter.on("bumped", ({ count }) => void bumps.push(count));
		counter.subscribe((state) => void seen.push(state.count));

		await expect(counter.methods.increment({ by: 2 })).resolves.toEqual({ count: 2 });

		expect(bumps).toEqual([2]);
		expect(seen).toEqual([2]);
	});

	it("validates method input and keeps expected errors while scrubbing unexpected ones", async () => {
		const kernel = createKernel({ process: "main", registrations: [host(), guest("acme.guest")] });
		await kernel.activate();
		const counter = kernel.sdkFor("acme.guest").domainObjects.get(Counter)!;

		await expect(
			counter.methods.increment({ by: "two" } as unknown as { by: number }),
		).rejects.toMatchObject({ code: "VALIDATION" });
		await expect(counter.methods.fail({ expected: true })).rejects.toMatchObject({
			code: "NOT_FOUND",
			message: "Nothing here.",
		});
		await expect(counter.methods.fail({ expected: false })).rejects.toMatchObject({
			code: "INTERNAL",
			message: expect.not.stringContaining("secret"),
		});
	});

	it("dispatches to method implementations built as a proxy", async () => {
		const kernel = createKernel({
			process: "main",
			registrations: [
				host((sdk) => {
					sdk.domainObjects.provide(Counter, () => ({
						initialState: { count: 0, items: {} },
						methods: new Proxy({} as Record<string, () => string>, {
							get: (_target, method) => () => `proxied ${String(method)}`,
						}) as never,
					}));
				}),
				guest("acme.guest"),
			],
		});
		await kernel.activate();
		const counter = kernel.sdkFor("acme.guest").domainObjects.get(Counter)!;

		await expect(counter.methods.whoami(undefined)).resolves.toBe("proxied whoami");
		await expect(
			(counter.methods as unknown as Record<string, (input: unknown) => Promise<unknown>>)[
				"constructor"
			]!(undefined),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	it("rejects state that does not match the schema", async () => {
		let provider: ReturnType<typeof provideCounter> | undefined;
		const kernel = createKernel({
			process: "main",
			registrations: [host((sdk) => void (provider = provideCounter(sdk)))],
		});
		await kernel.activate();

		expect(() => provider!.setState({ count: "x" } as never)).toThrow(/state/i);
	});

	it("forgets a subscription's cleanup once the plugin unsubscribes", async () => {
		const kernel = createKernel({ process: "main", registrations: [host()] });
		await kernel.activate();
		const scope = new DisposableScope();
		const sdk = createPluginSdk({
			pluginId: "acme.guest",
			process: "main",
			scope,
			isActive: () => true,
			extensions: kernel.extensions,
			domainObjects: kernel.domainObjects,
			contextKeys: kernel.contextKeys,
			logger: SILENT_LOGGER,
			host: {},
		});
		const counter = sdk.domainObjects.get(Counter)!;
		const before = scope.size;

		for (let index = 0; index < 1000; index += 1) {
			counter.subscribe(() => {})();
			counter.on("bumped", () => {})();
		}

		expect(scope.size).toBe(before);
	});

	it("requires the domain's permission from callers other than the owner", async () => {
		const kernel = createKernel({
			process: "main",
			registrations: [
				host(),
				guest("acme.plain"),
				guest("acme.trusted", { permissions: { host: ["windows"] } }),
			],
		});
		await kernel.activate();

		await expect(
			kernel.sdkFor("acme.plain").domainObjects.get(Guarded)!.methods.touch(undefined),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
		await expect(
			kernel.sdkFor("acme.trusted").domainObjects.get(Guarded)!.methods.touch(undefined),
		).resolves.toBe("ok");
	});
});

describe("domain registry — across processes", () => {
	const DOMAIN_CALL = "kernel:domain-call";

	async function bootPair() {
		const transports = createLinkedTransports();
		const main = createKernel({
			process: "main",
			transport: transports.main,
			registrations: [host(), guest("acme.guest"), guest("acme.plain"), guest("acme.daemon")],
			webPlugins: ["acme.host", "acme.guest", "acme.plain"],
		});
		await main.activate();
		const window = transports.connectRenderer("w1");
		const renderer = createKernel({
			process: "renderer",
			windowId: "w1",
			transport: window,
			registrations: [host(() => {}), guest("acme.guest"), guest("acme.plain")],
		});
		await renderer.activate();
		const forge = (payload: unknown) => window.request(DOMAIN_CALL, payload);
		return { main, renderer, forge };
	}

	it("mirrors state and events from the home process into the renderer", async () => {
		const { main, renderer } = await bootPair();
		const counter = renderer.sdkFor("acme.guest").domainObjects.get(Counter)!;
		expect(counter.getState().count).toBe(0);
		const bumps: number[] = [];
		const states: number[] = [];
		counter.on("bumped", ({ count }) => void bumps.push(count));
		counter.subscribe((state) => void states.push(state.count));

		await main.sdkFor("acme.guest").domainObjects.get(Counter)!.methods.increment({ by: 3 });
		await renderer.flush();

		expect(states).toEqual([3]);
		expect(bumps).toEqual([3]);
	});

	it("still reaches windows, and every window listener, when a listener throws", async () => {
		const { main, renderer } = await bootPair();
		const throwing = () => {
			throw new Error("listener bug");
		};
		main.sdkFor("acme.guest").domainObjects.get(Counter)!.on("bumped", throwing);
		const inWindow = renderer.sdkFor("acme.guest").domainObjects.get(Counter)!;
		const bumps: number[] = [];
		const states: number[] = [];
		inWindow.on("bumped", throwing);
		inWindow.subscribe(throwing);
		inWindow.on("bumped", ({ count }) => void bumps.push(count));
		inWindow.subscribe((state) => void states.push(state.count));

		await main.sdkFor("acme.plain").domainObjects.get(Counter)!.methods.increment({ by: 4 });
		await renderer.flush();

		expect(states).toEqual([4]);
		expect(bumps).toEqual([4]);
	});

	it("forwards method calls to the home process with the caller's identity and permissions", async () => {
		const { renderer } = await bootPair();

		await expect(
			renderer.sdkFor("acme.guest").domainObjects.get(Counter)!.methods.whoami(undefined),
		).resolves.toBe("acme.guest (renderer)");
		await expect(
			renderer.sdkFor("acme.plain").domainObjects.get(Guarded)!.methods.touch(undefined),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
	});

	it("withdraws the proxy when the provider deactivates", async () => {
		const { main, renderer } = await bootPair();
		const removed: string[] = [];
		renderer
			.sdkFor("acme.guest")
			.domainObjects.track(Counter, { added: () => {}, removed: () => void removed.push("gone") });

		await main.deactivate();
		await renderer.flush();

		expect(renderer.sdkFor("acme.guest").domainObjects.get(Counter)).toBeNull();
		expect(removed).toEqual(["gone"]);
	});

	it("tells a method the caller called from a window", async () => {
		const { renderer } = await bootPair();

		await expect(
			renderer.kernelSdk.domainObjects.get(Counter)!.methods.whoami(undefined),
		).resolves.toBe("kernel (renderer)");
	});

	it("tells a method which window called it", async () => {
		const { main, renderer } = await bootPair();

		await expect(
			renderer.sdkFor("acme.guest").domainObjects.get(Counter)!.methods.whichWindow(undefined),
		).resolves.toBe("w1");
		await expect(
			main.sdkFor("acme.guest").domainObjects.get(Counter)!.methods.whichWindow(undefined),
		).resolves.toBe("none");
	});

	it("gives the kernel in a window only the permissions its own screens need", async () => {
		const { renderer, forge } = await bootPair();

		await expect(
			renderer.kernelSdk.domainObjects.get(Guarded)!.methods.touch(undefined),
		).resolves.toBe("ok");
		await expect(
			renderer.kernelSdk.domainObjects.get(Clipboard)!.methods.read(undefined),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
		await expect(
			forge({ domainId: Clipboard.id, method: "read", input: undefined, caller: "kernel" }),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
	});

	it("refuses window callers claiming a plugin with no web entry, or no plugin at all", async () => {
		const { forge } = await bootPair();
		const call = (caller: string) =>
			forge({ domainId: Counter.id, method: "whoami", input: undefined, caller });

		await expect(call("acme.daemon")).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
		await expect(call("acme.nobody")).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
		await expect(call("acme.plain")).resolves.toBe("acme.plain (renderer)");
	});

	it("keeps home-only methods out of windows, even for the owner", async () => {
		const { main, renderer, forge } = await bootPair();

		await expect(
			main.sdkFor("acme.guest").domainObjects.get(Vault)!.methods.reveal(undefined),
		).resolves.toBe("secret");
		await expect(
			renderer.sdkFor("acme.guest").domainObjects.get(Vault)!.methods.reveal(undefined),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
		await expect(
			forge({ domainId: Vault.id, method: "reveal", input: undefined, caller: "acme.host" }),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
		await expect(
			forge({ domainId: Vault.id, method: "reveal", input: undefined, caller: "kernel" }),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
	});

	it("rejects malformed calls and methods that are not the domain's own", async () => {
		const { forge } = await bootPair();

		await expect(forge({ domainId: Counter.id, method: "whoami" })).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(forge("not a call")).rejects.toMatchObject({ code: "VALIDATION" });
		await expect(
			forge({
				domainId: Counter.id,
				method: "constructor",
				input: undefined,
				caller: "acme.guest",
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		await expect(
			forge({ domainId: Counter.id, method: "toString", input: undefined, caller: "acme.guest" }),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});
});

const Mirror = defineDomainObject({
	id: "acme.guest/mirror",
	home: "main",
	state: z.object({ total: z.number(), lastBumped: z.number().nullable() }),
	methods: {
		bumpSource: method(z.object({ by: z.number() }), z.number()),
	},
});

const ToolPoint = defineExtensionPoint({
	id: "acme.host/tool",
	kind: "additive",
	metadata: z.object({}),
	implementation: implementation<{ readonly run: () => string }>("main"),
});

describe("actor-scoped domain objects and subscription tracking", () => {
	it("tracks active domain object factory subscriptions with domain-object identity and cleans up on deactivation", async () => {
		const disposed: string[] = [];
		const kernel = createKernel({
			process: "main",
			registrations: [
				host(),
				testPlugin("acme.guest", {
					manifest: {
						requires: { [Counter.id]: "required" },
						domainObjects: [{ id: "mirror", home: "main" }],
					},
					definitions: { domainObjects: [Mirror] },
					entry: {
						register(sdk) {
							sdk.domainObjects.provide(Mirror, (ctx) => ({
								initialState: { total: 0, lastBumped: null },
								methods: {
									bumpSource: async ({ by }) => {
										const counter = ctx.domainObjects.get(Counter);
										if (!counter) return -1;
										const result = await counter.methods.increment({ by });
										return result.count;
									},
								},
								start() {
									ctx.onDispose(() => void disposed.push("mirror"));
									ctx.domainObjects.track(Counter, {
										added(handle) {
											ctx.update((s) => ({ ...s, total: handle.getState().count }));
											handle.subscribe((state) =>
												ctx.update((s) => ({ ...s, total: state.count })),
											);
											handle.on("bumped", ({ count }) =>
												ctx.update((s) => ({ ...s, lastBumped: count })),
											);
										},
										removed() {},
									});
								},
							}));
						},
					},
				}),
			],
		});

		const subscriptionChanges: number[] = [];
		kernel.domainObjects.onSubscriptionsChange(() => {
			subscriptionChanges.push(kernel.domainObjects.subscriptions().length);
		});

		await kernel.activate();

		expect(kernel.domainObjects.subscriptions()).toEqual([
			{
				domainId: Counter.id,
				subscriber: { kind: "domain-object", id: Mirror.id, pluginId: "acme.guest" },
				state: true,
				events: ["bumped"],
			},
		]);
		expect(subscriptionChanges.length).toBeGreaterThan(0);

		const mirror = kernel.sdkFor("acme.guest").domainObjects.get(Mirror)!;
		expect(await mirror.methods.bumpSource({ by: 3 })).toBe(3);
		expect(mirror.getState()).toEqual({ total: 3, lastBumped: 3 });

		await kernel.deactivate();
		expect(disposed).toEqual(["mirror"]);
		expect(kernel.domainObjects.subscriptions()).toEqual([]);
	});

	it("rolls back the domain object and disposes its scope when start() throws", async () => {
		const disposed: string[] = [];
		const kernel = createKernel({
			process: "main",
			registrations: [
				host(),
				testPlugin("acme.guest", {
					manifest: {
						requires: { [Counter.id]: "required" },
						domainObjects: [{ id: "mirror", home: "main" }],
					},
					definitions: { domainObjects: [Mirror] },
					entry: {
						register(sdk) {
							expect(() =>
								sdk.domainObjects.provide(Mirror, (ctx) => ({
									initialState: { total: 0, lastBumped: null },
									methods: { bumpSource: () => 0 },
									start() {
										ctx.onDispose(() => void disposed.push("rolled-back"));
										ctx.domainObjects.get(Counter)?.subscribe(() => {});
										throw new Error("boom in start");
									},
								})),
							).toThrow("boom in start");
						},
					},
				}),
			],
		});

		await kernel.activate();
		expect(kernel.domainObjects.isProvided(Mirror.id)).toBe(false);
		expect(disposed).toEqual(["rolled-back"]);
		expect(kernel.domainObjects.subscriptions()).toEqual([]);
	});

	it("refuses state/emit access synchronously before the factory returns initialState", async () => {
		let caught: unknown;
		const kernel = createKernel({
			process: "main",
			registrations: [
				testPlugin("acme.guest", {
					manifest: { domainObjects: [{ id: "mirror", home: "main" }] },
					definitions: { domainObjects: [Mirror] },
					entry: {
						register(sdk) {
							try {
								sdk.domainObjects.provide(Mirror, (ctx) => {
									void ctx.state;
									return {
										initialState: { total: 0, lastBumped: null },
										methods: { bumpSource: () => 0 },
									};
								});
							} catch (error) {
								caught = error;
							}
						},
					},
				}),
			],
		});

		await kernel.activate();
		expect(caught).toMatchObject({ code: "UNAVAILABLE" });
		expect(String(caught)).toMatch(/not registered yet/i);
		expect(kernel.domainObjects.isProvided(Mirror.id)).toBe(false);
	});

	it("attributes implementWith subscriptions to the contribution and cleans them up when unbound", async () => {
		let unimplement: (() => void) | undefined;
		const disposed: string[] = [];
		const kernel = createKernel({
			process: "main",
			registrations: [
				testPlugin("acme.host", {
					manifest: {
						...hostManifest,
						extensionPoints: [{ id: "tool", kind: "additive" }],
					},
					definitions: {
						domainObjects: [Counter, Guarded, Clipboard, Vault],
						objectTypes: [CounterItem],
						extensionPoints: [ToolPoint],
					},
					entry: {
						register: (sdk) => {
							provideCounter(sdk);
						},
					},
				}),
				testPlugin("acme.guest", {
					manifest: {
						requires: { [Counter.id]: "required", [ToolPoint.id]: "required" },
						contributes: { extensions: { [ToolPoint.id]: [{ id: "watch" }] } },
					},
					entry: {
						register(sdk) {
							unimplement = sdk.extensions.implementWith(ToolPoint, "watch", (ctx) => {
								ctx.onDispose(() => void disposed.push("watch"));
								ctx.domainObjects.get(Counter)?.on("bumped", () => {});
								return { run: () => ctx.contributionKey };
							});
						},
					},
				}),
			],
		});

		await kernel.activate();
		expect(kernel.domainObjects.subscriptions()).toEqual([
			{
				domainId: Counter.id,
				subscriber: {
					kind: "contribution",
					id: "acme.guest/watch",
					pointId: ToolPoint.id,
					pluginId: "acme.guest",
				},
				state: false,
				events: ["bumped"],
			},
		]);

		unimplement!();
		expect(disposed).toEqual(["watch"]);
		expect(kernel.domainObjects.subscriptions()).toEqual([]);
	});

	it("mirrors main-process live subscriptions to windows through kernel/domain-objects", async () => {
		const { renderer } = await createTestKernelPair({
			main: [
				host(),
				testPlugin("acme.guest", {
					manifest: {
						main: "main.js",
						web: "web.js",
						requires: { [Counter.id]: "required" },
						domainObjects: [{ id: "mirror", home: "main" }],
					},
					definitions: { domainObjects: [Mirror] },
					entry: {
						register(sdk) {
							sdk.domainObjects.provide(Mirror, (ctx) => ({
								initialState: { total: 0, lastBumped: null },
								methods: { bumpSource: () => 0 },
								start() {
									ctx.domainObjects.track(Counter, {
										added(handle) {
											handle.on("bumped", () => {});
										},
										removed() {},
									});
								},
							}));
						},
					},
				}),
			],
			renderer: [
				testPlugin("acme.host", {
					manifest: hostManifest,
					definitions: {
						domainObjects: [Counter, Guarded, Clipboard, Vault],
						objectTypes: [CounterItem],
					},
					entry: { register: () => {} },
				}),
			],
		});

		const mirrored = renderer.kernelSdk.domainObjects.get(KernelDomainObjects)!.getState();
		expect(mirrored.subscriptions).toContainEqual({
			domainId: Counter.id,
			subscriber: { kind: "domain-object", id: Mirror.id, pluginId: "acme.guest" },
			state: false,
			events: ["bumped"],
		});
	});

	it("allows a tracker's added() callback to call methods using ctx.state synchronously", async () => {
		let result: Promise<{ count: number }> | undefined;
		const kernel = createKernel({
			process: "main",
			registrations: [
				testPlugin("acme.guest", {
					manifest: { main: "main.js" },
					entry: {
						register(sdk) {
							sdk.domainObjects.track(Counter, {
								added(handle) {
									result = handle.methods.increment({ by: 3 });
								},
								removed() {},
							});
						},
					},
				}),
				host((sdk) => {
					sdk.domainObjects.provide(Counter, (ctx) => ({
						initialState: { count: 1, items: {} },
						methods: {
							increment: ({ by }) => {
								const count = ctx.state.count + by;
								ctx.setState({ ...ctx.state, count });
								return { count };
							},
							whoami: () => "",
							whichWindow: () => "",
							fail: () => undefined,
						},
					}));
				}),
			],
		});
		await kernel.activate();

		await expect(result).resolves.toEqual({ count: 4 });
	});

	it("notifies subscription listeners only once when withdrawing an entry whose trackers unsubscribe in removed()", async () => {
		let removed = false;
		const kernel = createKernel({
			process: "main",
			registrations: [
				testPlugin("acme.guest", {
					manifest: { main: "main.js" },
					entry: {
						register(sdk) {
							let stopState: (() => void) | undefined;
							let stopEvent: (() => void) | undefined;
							sdk.domainObjects.track(Counter, {
								added(handle) {
									stopState = handle.subscribe(() => {});
									stopEvent = handle.on("bumped", () => {});
								},
								removed() {
									removed = true;
									stopState?.();
									stopEvent?.();
								},
							});
						},
					},
				}),
				host(),
			],
		});
		await kernel.activate();

		let notifications = 0;
		kernel.domainObjects.onSubscriptionsChange(() => {
			notifications += 1;
		});

		await kernel.deactivate();
		expect(removed).toBe(true);
		expect(notifications).toBe(1);
		expect(kernel.domainObjects.subscriptions()).toEqual([]);
	});
});
