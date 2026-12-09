import { describe, expect, it, vi } from "vitest";

import {
	KernelFlags,
	KernelFlagSource,
	KernelIdentityProvider,
	KernelLinkedAccount,
	KernelService,
	type AccountInput,
	type FlagSource,
	type FlagValue,
	type IdentityState,
} from "../builtins";
import type { PluginRegistration } from "../plugin";
import { testPlugin } from "../test-fixtures";
import { createTestHost, createTestKernelPair } from "../testing";
import { createMainKernel, type MainKernelHost } from "./main-kernel";

/** A flag source whose values the test sets; null until it has answered. */
function fakeSource(initial: Record<string, FlagValue> | null = null) {
	let values = initial;
	const listeners = new Set<() => void>();
	const identities: IdentityState[] = [];
	const source: FlagSource = {
		values: () => values,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		identify: (identity) => void identities.push(identity),
	};
	return {
		source,
		identities,
		set(next: Record<string, FlagValue>) {
			values = next;
			for (const listener of listeners) listener();
		},
	};
}

function declaring(id: string, flags: Record<string, unknown>[], extra = {}): PluginRegistration {
	return testPlugin(id, {
		manifest: { contributes: { extensions: { "kernel/flag": flags } }, ...extra },
		entry: { register: () => {} },
	});
}

function sourcePlugin(source: FlagSource): PluginRegistration {
	return testPlugin("acme.flags", {
		manifest: { contributes: { extensions: { "kernel/flag-source": [{ id: "remote" }] } } },
		entry: { register: (sdk) => void sdk.extensions.implement(KernelFlagSource, "remote", source) },
	});
}

async function boot(registrations: PluginRegistration[], host: Partial<MainKernelHost> = {}) {
	const kernel = createMainKernel({ registrations, host: createTestHost(host) });
	await kernel.start();
	await kernel.flush();
	return { kernel, flags: kernel.kernelSdk.domainObjects.get(KernelFlags)! };
}

const BOARD = { id: "board", description: "The workspace board." };

describe("kernel/flags", () => {
	it("gives every declared flag its default, ready at once without a flag source", async () => {
		const { kernel, flags } = await boot([
			declaring("acme.board", [BOARD, { id: "limit", description: "Max", default: 3 }]),
		]);

		expect(flags.getState()).toEqual({
			ready: true,
			flags: {
				board: {
					value: false,
					default: false,
					description: "The workspace board.",
					pluginId: "acme.board",
					origin: "default",
				},
				limit: {
					value: 3,
					default: 3,
					description: "Max",
					pluginId: "acme.board",
					origin: "default",
				},
			},
		});
		expect(flags.lookup("limit")).toMatchObject({ value: 3 });
		expect(kernel.contextKeys.get("kernel/flag:board")).toBe(false);
	});

	it("takes declared flags' values from the flag source once it answers", async () => {
		const remote = fakeSource();
		const { kernel, flags } = await boot([
			declaring("acme.board", [BOARD]),
			sourcePlugin(remote.source),
		]);
		const changed = vi.fn();
		flags.on("changed", changed);

		expect(flags.getState().ready).toBe(false);

		remote.set({ board: true, undeclared: true });

		expect(flags.getState().ready).toBe(true);
		expect(flags.lookup("board")).toMatchObject({ value: true, origin: "source" });
		expect(flags.lookup("undeclared")).toBeNull();
		expect(kernel.contextKeys.get("kernel/flag:board")).toBe(true);
		expect(changed).toHaveBeenCalledWith({ ids: ["board"] });

		remote.set({});
		expect(flags.lookup("board")).toMatchObject({ value: false, origin: "default" });
		expect(kernel.contextKeys.get("kernel/flag:board")).toBe(false);
	});

	it("asks the flag source to evaluate for the identity, and again when it changes", async () => {
		const remote = fakeSource({});
		let account: AccountInput | null = null;
		const listeners = new Set<() => void>();
		const identityPlugin = testPlugin("acme.account", {
			manifest: { contributes: { extensions: { "kernel/identity-provider": [{ id: "me" }] } } },
			entry: {
				register: (sdk) =>
					void sdk.extensions.implement(KernelIdentityProvider, "me", {
						current: () => account,
						subscribe: (listener) => {
							listeners.add(listener);
							return () => listeners.delete(listener);
						},
					}),
			},
		});
		await boot([identityPlugin, sourcePlugin(remote.source)]);

		account = { id: "u1" };
		for (const listener of listeners) listener();

		expect(remote.identities.map((identity) => identity.primary?.id ?? null)).toEqual([null, "u1"]);
	});

	it("lets the host's overrides win over the flag source", async () => {
		const remote = fakeSource({ board: false });
		const { flags } = await boot([declaring("acme.board", [BOARD]), sourcePlugin(remote.source)], {
			flagOverrides: { board: true },
		});

		expect(flags.lookup("board")).toMatchObject({ value: true, origin: "override" });
	});

	it("keeps the first declaration of a flag id", async () => {
		const warn = vi.fn();
		const kernel = createMainKernel({
			registrations: [
				declaring("acme.first", [BOARD]),
				declaring("acme.second", [{ id: "board", description: "Again", default: true }]),
			],
			host: createTestHost(),
			logger: { debug() {}, info() {}, warn, error() {} },
		});
		await kernel.start();

		expect(kernel.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			pluginId: "acme.first",
			value: false,
		});
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('"board"'));
	});

	it("starts a plugin behind its own flag once the flag source turns it on", async () => {
		const remote = fakeSource();
		const activate = vi.fn();
		const gated = testPlugin("acme.developer", {
			manifest: {
				when: { all: ["kernel/flag:developer"] },
				contributes: {
					extensions: { "kernel/flag": [{ id: "developer", description: "Developer tools." }] },
				},
			},
			entry: { register: activate },
		});
		const { kernel } = await boot([gated, sourcePlugin(remote.source)]);
		expect(kernel.pluginState("acme.developer")).toBe("inactive");

		remote.set({ developer: true });
		await kernel.flush();

		expect(kernel.pluginState("acme.developer")).toBe("active");
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("mirrors flags and their context keys to windows", async () => {
		const remote = fakeSource({ board: true });
		const { renderer } = await createTestKernelPair({
			main: [declaring("acme.board", [BOARD]), sourcePlugin(remote.source)],
			renderer: [],
		});

		expect(renderer.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			value: true,
		});
		expect(renderer.contextKeys.get("kernel/flag:board")).toBe(true);
	});

	it("waits until every initial plugin activates before identifying, without blocking start", async () => {
		const observed: string[] = [];
		let releaseIdentify!: () => void;
		const remote = fakeSource();
		const source: FlagSource = {
			...remote.source,
			identify: (identity) => {
				observed.push(
					`identify:${identity.primary?.id ?? "none"}:${identity.linked.map((a) => a.id).join(",")}`,
				);
				return new Promise<void>((resolve) => {
					releaseIdentify = resolve;
				});
			},
		};
		const linkedPlugin = testPlugin("acme.linked", {
			manifest: {
				contributes: { extensions: { "kernel/linked-account": [{ id: "extra" }] } },
			},
			entry: {
				register: (sdk) => {
					observed.push("linked:activate");
					sdk.extensions.implement(KernelLinkedAccount, "extra", {
						current: () => ({ id: "linked-1" }),
						subscribe: () => () => {},
					});
				},
			},
		});

		const kernel = createMainKernel({
			registrations: [sourcePlugin(source), linkedPlugin],
			host: createTestHost(),
		});
		await kernel.start();

		expect(observed).toEqual(["linked:activate", "identify:none:linked-1"]);
		releaseIdentify();
	});

	it("waits for environmentReady before identifying so shell proxy env vars are loaded first", async () => {
		let releaseEnv!: () => void;
		const environmentReady = new Promise<void>((resolve) => {
			releaseEnv = resolve;
		});
		const remote = fakeSource();
		const kernel = createMainKernel({
			registrations: [sourcePlugin(remote.source)],
			host: createTestHost(),
		});
		await kernel.start({ environmentReady });

		expect(remote.identities).toHaveLength(0);

		releaseEnv();
		await vi.waitFor(() => expect(remote.identities).toHaveLength(1));
	});
});

describe("disposing the flag source", () => {
	it("disposes the active flag source once at quit, after background services stop", async () => {
		const order: string[] = [];
		const remote = fakeSource({ board: true });
		const dispose = vi.fn(async () => {
			order.push("flags disposed");
		});
		const kernel = createMainKernel({
			registrations: [
				declaring("acme.board", [BOARD]),
				sourcePlugin({ ...remote.source, dispose }),
				testPlugin("acme.worker", {
					manifest: {
						contributes: {
							extensions: {
								"kernel/service": [
									{ id: "sync", title: "Sync", kind: "daemon", startOn: "activation" },
								],
							},
						},
					},
					entry: {
						register: (sdk) =>
							void sdk.extensions.implement(KernelService, "sync", {
								start: () => {},
								stop: () => {
									order.push(
										`service stopped (board=${sdk.domainObjects.get(KernelFlags)?.getState().flags["board"]?.value})`,
									);
								},
							}),
					},
				}),
			],
			host: createTestHost(),
		});
		await kernel.start();
		await kernel.windowShown();

		await kernel.stop();

		expect(dispose).toHaveBeenCalledOnce();
		expect(order).toEqual(["service stopped (board=true)", "flags disposed"]);
	});

	it("logs and continues shutdown when the flag source fails to dispose", async () => {
		const remote = fakeSource({});
		const error = vi.fn();
		const kernel = createMainKernel({
			registrations: [
				sourcePlugin({
					...remote.source,
					dispose: () => Promise.reject(new Error("close failed")),
				}),
			],
			host: createTestHost(),
			logger: { debug() {}, info() {}, warn() {}, error },
		});
		await kernel.start();

		await expect(kernel.stop()).resolves.toBeUndefined();
		expect(error).toHaveBeenCalledWith(expect.stringContaining("flag source"), expect.anything());
	});

	it("keeps a shadowed winner alive for fallback and disposes all bound sources once at quit", async () => {
		const first = fakeSource({ board: false });
		const firstDispose = vi.fn();
		const second = fakeSource({ board: true });
		const secondDispose = vi.fn();
		let unbindSecond!: () => void;

		const kernel = createMainKernel({
			registrations: [
				declaring("acme.board", [BOARD], {
					contextKeys: [{ id: "swap", scope: "global", description: "Swap flag source." }],
				}),
				sourcePlugin({ ...first.source, dispose: firstDispose }),
				testPlugin("acme.override", {
					manifest: {
						when: { all: ["acme.board/swap"] },
						contributes: {
							extensions: { "kernel/flag-source": [{ id: "alt", priority: 100 }] },
						},
					},
					entry: {
						register: (sdk) => {
							unbindSecond = sdk.extensions.implement(KernelFlagSource, "alt", {
								...second.source,
								dispose: secondDispose,
							});
						},
					},
				}),
			],
			host: createTestHost(),
		});
		await kernel.start();
		expect(first.identities).toHaveLength(1);

		kernel.sdkFor("acme.board").context.set("swap", true);
		await kernel.flush();

		expect(firstDispose).not.toHaveBeenCalled();
		expect(second.identities).toHaveLength(1);
		expect(kernel.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			value: true,
		});

		// Unbinding the shadowing winner disposes it and falls back to the still-alive first source.
		unbindSecond();
		expect(secondDispose).toHaveBeenCalledOnce();
		expect(first.identities).toHaveLength(2);
		expect(kernel.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			value: false,
		});

		await kernel.stop();
		expect(firstDispose).toHaveBeenCalledOnce();
		expect(secondDispose).toHaveBeenCalledOnce();
	});
});
