import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
	KernelApp,
	KernelFlagSource,
	KernelService,
	KernelTelemetrySink,
	type FlagSource,
} from "../builtins";
import { defineDomainObject } from "../domain-object";
import type { PluginRegistration } from "../plugin";
import type { PluginSdk } from "../sdk";
import { testPlugin } from "../test-fixtures";
import {
	createMainKernel,
	DEFAULT_PLUGIN_STOP_TIMEOUT_MS,
	DEFAULT_STOP_CAP_MS,
	type MainKernelHost,
} from "./main-kernel";

function fakeHost(overrides: Partial<MainKernelHost> = {}): MainKernelHost {
	return {
		platform: "mac",
		version: "1.0.0",
		confirm: async () => true,
		quit: () => {},
		relaunch: () => {},
		...overrides,
	};
}

function boot(registrations: readonly PluginRegistration[], host = fakeHost()) {
	return createMainKernel({ registrations, host });
}

function deferred() {
	let resolve = () => {};
	let reject: (reason?: unknown) => void = () => {};
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function flagsPlugin(initial: Record<string, boolean> = {}) {
	let sdk: PluginSdk | undefined;
	return {
		set: (flag: string, on: boolean) => sdk!.context.set(`flag:${flag}`, on),
		registration: testPlugin("acme.flags", {
			manifest: { contextKeys: [{ id: "flag:*", scope: "global" }] },
			entry: {
				register: (flagsSdk) => {
					sdk = flagsSdk;
					for (const [flag, on] of Object.entries(initial)) sdk.context.set(`flag:${flag}`, on);
				},
			},
		}),
	};
}

afterEach(() => {
	vi.useRealTimers();
});

describe("plugin lifecycle — start", () => {
	it("runs start(sdk) after all initial plugins activate, passing each plugin's active sdk", async () => {
		const events: string[] = [];
		const CoreStore = defineDomainObject({
			id: "acme.core/store",
			home: "main",
			state: z.object({ ready: z.boolean() }),
		});
		const kernel = boot([
			testPlugin("acme.core", {
				manifest: { domainObjects: [{ id: "store", home: "main" }] },
				definitions: { domainObjects: [CoreStore] },
				entry: {
					register: (sdk) => {
						events.push("activate:core");
						sdk.domainObjects.provide(CoreStore, () => ({
							initialState: { ready: true },
							methods: {},
						}));
					},
					start: (sdk) => {
						events.push(`start:core:${sdk.pluginId}`);
					},
				},
			}),
			testPlugin("acme.feature", {
				manifest: { requires: { "acme.core/store": "required" } },
				entry: {
					register: () => void events.push("activate:feature"),
					start: (sdk) => {
						const ready = sdk.domainObjects.get(CoreStore)?.getState().ready;
						events.push(`start:feature:${sdk.pluginId}:${String(ready)}`);
					},
				},
			}),
		]);

		await kernel.start();

		expect(events).toEqual([
			"activate:core",
			"activate:feature",
			"start:core:acme.core",
			"start:feature:acme.feature:true",
		]);
	});

	it("runs start(sdk) non-blockingly and concurrently without holding start(), windowShown(), or flush()", async () => {
		const slowStart = deferred();
		const events: string[] = [];
		const kernel = boot([
			testPlugin("acme.slow", {
				entry: {
					register: () => {},
					start: async () => {
						events.push("slow:begin");
						await slowStart.promise;
						events.push("slow:end");
					},
				},
			}),
			testPlugin("acme.fast", {
				entry: {
					register: () => {},
					start: () => void events.push("fast"),
				},
			}),
		]);

		await kernel.start();
		await kernel.windowShown();
		await kernel.flush();

		expect(events).toEqual(["slow:begin", "fast"]);
		expect(kernel.kernelSdk.domainObjects.get(KernelApp)!.getState().phase).toBe("ready");

		slowStart.resolve();
		await vi.waitFor(() => expect(events).toEqual(["slow:begin", "fast", "slow:end"]));
	});

	it("waits for environmentReady before firing start(sdk), whether it resolves or rejects", async () => {
		for (const outcome of ["resolve", "reject"] as const) {
			const env = deferred();
			const start = vi.fn();
			const kernel = boot([testPlugin("acme.a", { entry: { register: () => {}, start } })]);

			await kernel.start({ environmentReady: env.promise });
			expect(start).not.toHaveBeenCalled();

			if (outcome === "resolve") env.resolve();
			else env.reject(new Error("shell env failed"));

			await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
		}
	});

	it("never calls start or stop for disabled, unresolved, activation-failed, inactive, or safe-mode plugins", async () => {
		const CoreThing = defineDomainObject({
			id: "acme.missing/thing",
			home: "main",
			state: z.object({}),
		});
		const calls: string[] = [];
		const flags = flagsPlugin({ beta: false });
		const tracked = (id: string, manifest: Record<string, unknown> = {}, failActivate = false) =>
			testPlugin(id, {
				manifest,
				entry: {
					register: () => {
						if (failActivate) throw new Error("boom");
					},
					start: () => void calls.push(`start:${id}`),
					stop: () => void calls.push(`stop:${id}`),
				},
			});

		const kernel = boot(
			[
				flags.registration,
				tracked("acme.disabled"),
				tracked("acme.unresolved", { requires: { [CoreThing.id]: "required" } }),
				tracked("acme.failed", {}, true),
				tracked("acme.inactive", { when: { all: ["acme.flags/flag:beta"] } }),
			],
			fakeHost({ plugins: { loadDisabled: () => ["acme.disabled"], saveDisabled: () => {} } }),
		);

		await kernel.start();
		await kernel.stop();

		expect(calls).toEqual([]);

		const safeStart = vi.fn();
		const safeStop = vi.fn();
		const safeKernel = boot(
			[
				testPlugin("acme.safe", {
					entry: { register: () => {}, start: safeStart, stop: safeStop },
				}),
			],
			fakeHost({ safeMode: true }),
		);
		await safeKernel.start();
		await safeKernel.stop();

		expect(safeStart).not.toHaveBeenCalled();
		expect(safeStop).not.toHaveBeenCalled();
	});

	it("isolates synchronous and asynchronous errors in start(sdk)", async () => {
		const siblingStart = vi.fn();
		const kernel = boot([
			testPlugin("acme.sync-throw", {
				entry: {
					register: () => {},
					start: () => {
						throw new Error("sync boom");
					},
				},
			}),
			testPlugin("acme.async-throw", {
				entry: {
					register: () => {},
					start: async () => {
						throw new Error("async boom");
					},
				},
			}),
			testPlugin("acme.healthy", {
				entry: { register: () => {}, start: siblingStart },
			}),
		]);

		await expect(kernel.start()).resolves.toBeUndefined();
		await vi.waitFor(() => expect(siblingStart).toHaveBeenCalledOnce());
		expect(kernel.pluginState("acme.sync-throw")).toBe("active");
		expect(kernel.pluginState("acme.async-throw")).toBe("active");
		expect(kernel.pluginState("acme.healthy")).toBe("active");
	});
});

describe("plugin lifecycle — stop ordering, isolation, and timeouts", () => {
	it("stops services, then plugins in reverse dependency order, then flags/telemetry, then deactivates", async () => {
		const order: string[] = [];
		const CoreStore = defineDomainObject({
			id: "acme.core/store",
			home: "main",
			state: z.object({ alive: z.boolean() }),
		});
		const flagSource: FlagSource = {
			values: () => ({}),
			subscribe: () => () => {},
			identify: () => {},
			dispose: () => void order.push("flags:dispose"),
		};

		// Register feature BEFORE core to prove dependency order (not registration order) governs stop().
		const kernel = boot([
			testPlugin("acme.feature", {
				manifest: {
					requires: { "acme.core/store": "required" },
					contributes: {
						extensions: {
							"kernel/service": [
								{ id: "daemon", title: "Daemon", kind: "daemon", startOn: "activation" },
							],
						},
					},
				},
				entry: {
					register: (sdk) => {
						sdk.extensions.implement(KernelService, "daemon", {
							start: () => {},
							stop: () => void order.push("service:stop"),
						});
						sdk.onDispose(() => void order.push("dispose:feature"));
					},
					stop: () => {
						const alive = kernel
							.sdkFor("acme.feature")
							.domainObjects.get(CoreStore)
							?.getState().alive;
						order.push(`stop:feature:coreAlive=${String(alive)}`);
					},
				},
			}),
			testPlugin("acme.core", {
				manifest: {
					domainObjects: [{ id: "store", home: "main" }],
					contributes: {
						extensions: {
							"kernel/flag-source": [{ id: "flags" }],
							"kernel/telemetry-sink": [{ id: "sink" }],
						},
					},
				},
				definitions: { domainObjects: [CoreStore] },
				entry: {
					register: (sdk) => {
						sdk.domainObjects.provide(CoreStore, () => ({
							initialState: { alive: true },
							methods: {},
						}));
						sdk.extensions.implement(KernelFlagSource, "flags", flagSource);
						sdk.extensions.implement(KernelTelemetrySink, "sink", {
							deliver: () => {},
							flush: async () => {
								order.push("telemetry:flush");
							},
						});
						sdk.onDispose(() => void order.push("dispose:core"));
					},
					stop: () => void order.push("stop:core"),
				},
			}),
		]);

		await kernel.start();
		await kernel.services.settled();
		await kernel.stop();

		expect(order).toEqual([
			"service:stop",
			"stop:feature:coreAlive=true",
			"stop:core",
			"flags:dispose",
			"telemetry:flush",
			"dispose:feature",
			"dispose:core",
		]);
	});

	it("runs stop() on an active plugin that defines stop() without start()", async () => {
		const stop = vi.fn();
		const kernel = boot([testPlugin("acme.teardown", { entry: { register: () => {}, stop } })]);

		await kernel.start();
		await kernel.stop();

		expect(stop).toHaveBeenCalledOnce();
	});

	it("isolates throwing and rejecting stop() hooks so lower plugins still stop and deactivate", async () => {
		const order: string[] = [];
		const CoreStore = defineDomainObject({
			id: "acme.core/store",
			home: "main",
			state: z.object({}),
		});
		const kernel = boot([
			testPlugin("acme.core", {
				manifest: { domainObjects: [{ id: "store", home: "main" }] },
				definitions: { domainObjects: [CoreStore] },
				entry: {
					register: (sdk) => {
						sdk.onDispose(() => void order.push("dispose:core"));
					},
					stop: () => void order.push("stop:core"),
				},
			}),
			testPlugin("acme.sync-bad", {
				manifest: { requires: { "acme.core/store": "required" } },
				entry: {
					register: () => {},
					stop: () => {
						order.push("stop:sync-bad");
						throw new Error("sync stop boom");
					},
				},
			}),
			testPlugin("acme.async-bad", {
				manifest: { requires: { "acme.core/store": "required" } },
				entry: {
					register: () => {},
					stop: async () => {
						order.push("stop:async-bad");
						throw new Error("async stop boom");
					},
				},
			}),
		]);

		await kernel.start();
		await kernel.stop();

		expect(order).toEqual(["stop:async-bad", "stop:sync-bad", "stop:core", "dispose:core"]);
	});

	it("bounds each plugin's stop() with DEFAULT_PLUGIN_STOP_TIMEOUT_MS so lower plugins still stop", async () => {
		vi.useFakeTimers();
		const order: string[] = [];
		const CoreStore = defineDomainObject({
			id: "acme.core/store",
			home: "main",
			state: z.object({}),
		});
		const kernel = boot([
			testPlugin("acme.core", {
				manifest: { domainObjects: [{ id: "store", home: "main" }] },
				definitions: { domainObjects: [CoreStore] },
				entry: {
					register: (sdk) => {
						sdk.onDispose(() => void order.push("dispose:core"));
					},
					stop: () => void order.push("stop:core"),
				},
			}),
			testPlugin("acme.hang", {
				manifest: { requires: { "acme.core/store": "required" } },
				entry: {
					register: () => {},
					stop: () => {
						order.push("stop:hang");
						return new Promise(() => {});
					},
				},
			}),
		]);

		await kernel.start();
		const stopping = kernel.stop();
		await vi.advanceTimersByTimeAsync(DEFAULT_PLUGIN_STOP_TIMEOUT_MS);
		await stopping;

		expect(order).toEqual(["stop:hang", "stop:core", "dispose:core"]);
		expect(kernel.kernelSdk.domainObjects.get(KernelApp)!.getState().phase).toBe("stopped");
	});

	it("caps combined hanging stop() hooks at DEFAULT_STOP_CAP_MS and does not start more stops after the cap", async () => {
		vi.useFakeTimers();
		const stopped: string[] = [];
		const hanging = (id: string) =>
			testPlugin(id, {
				entry: {
					register: () => {},
					stop: () => {
						stopped.push(id);
						return new Promise(() => {});
					},
				},
			});
		// 5 plugins × 3 s = 15 s > 10 s cap, so the last plugin must not start stopping after the cap.
		const kernel = boot([
			hanging("acme.p1"),
			hanging("acme.p2"),
			hanging("acme.p3"),
			hanging("acme.p4"),
			hanging("acme.p5"),
		]);

		await kernel.start();
		const stopping = kernel.stop();
		await vi.advanceTimersByTimeAsync(DEFAULT_STOP_CAP_MS);
		await stopping;

		expect(kernel.kernelSdk.domainObjects.get(KernelApp)!.getState().phase).toBe("stopped");
		const stoppedAtCap = [...stopped];
		expect(stoppedAtCap.length).toBeGreaterThan(0);
		expect(stoppedAtCap.length).toBeLessThan(5);

		// Advancing timers further must not kick off remaining plugins' stop() hooks,
		// and no per-plugin stop timer should remain scheduled past the stop cap.
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(DEFAULT_PLUGIN_STOP_TIMEOUT_MS * 2);
		expect(stopped).toEqual(stoppedAtCap);
	});
});

describe("plugin lifecycle — early stop and at-most-once stop()", () => {
	it("never fires start() if stop() runs before environmentReady settles, while still calling stop() on active plugins", async () => {
		const env = deferred();
		const start = vi.fn();
		const stop = vi.fn();
		const serviceStart = vi.fn();
		const kernel = boot([
			testPlugin("acme.a", {
				manifest: {
					contributes: {
						extensions: {
							"kernel/service": [
								{ id: "svc", title: "Svc", kind: "daemon", startOn: "activation" },
							],
						},
					},
				},
				entry: {
					register: (sdk) => {
						sdk.extensions.implement(KernelService, "svc", { start: serviceStart });
					},
					start,
					stop,
				},
			}),
		]);

		await kernel.start({ environmentReady: env.promise });
		await kernel.stop();

		env.resolve();
		await Promise.resolve();
		await Promise.resolve();

		expect(start).not.toHaveBeenCalled();
		expect(serviceStart).not.toHaveBeenCalled();
		expect(stop).toHaveBeenCalledOnce();
	});

	it("runs stop() immediately even while start(sdk) is still pending", async () => {
		const neverFinishes = new Promise<void>(() => {});
		const stop = vi.fn();
		const kernel = boot([
			testPlugin("acme.pending", {
				entry: {
					register: () => {},
					start: () => neverFinishes,
					stop,
				},
			}),
		]);

		await kernel.start();
		await kernel.stop();

		expect(stop).toHaveBeenCalledOnce();
	});

	it("calls stop() at most once per plugin even when kernel.stop() is called multiple times", async () => {
		const stop = vi.fn();
		const kernel = boot([testPlugin("acme.once", { entry: { register: () => {}, stop } })]);

		await kernel.start();
		await Promise.all([kernel.stop(), kernel.stop()]);
		await kernel.stop();

		expect(stop).toHaveBeenCalledOnce();
	});
});

describe("plugin lifecycle — when-gated plugins", () => {
	it("fires start(sdk) immediately when a when-gated plugin activates after environmentReady", async () => {
		const flags = flagsPlugin({ beta: false });
		const start = vi.fn();
		const kernel = boot([
			flags.registration,
			testPlugin("acme.beta", {
				manifest: { when: { all: ["acme.flags/flag:beta"] } },
				entry: { register: () => {}, start },
			}),
		]);

		await kernel.start();
		expect(start).not.toHaveBeenCalled();

		flags.set("beta", true);
		await kernel.flush();

		expect(start).toHaveBeenCalledOnce();
		expect(start).toHaveBeenCalledWith(kernel.sdkFor("acme.beta"));
	});

	it("waits for environmentReady before starting a when-gated plugin that activates before it settles", async () => {
		const env = deferred();
		const flags = flagsPlugin({ beta: false });
		const start = vi.fn();
		const kernel = boot([
			flags.registration,
			testPlugin("acme.beta", {
				manifest: { when: { all: ["acme.flags/flag:beta"] } },
				entry: { register: () => {}, start },
			}),
		]);

		await kernel.start({ environmentReady: env.promise });
		flags.set("beta", true);
		await kernel.flush();
		expect(kernel.pluginState("acme.beta")).toBe("active");
		expect(start).not.toHaveBeenCalled();

		env.resolve();
		await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
	});

	it("runs service stop -> plugin stop() -> deactivate() -> dispose when a when-gated plugin turns off, and re-runs on re-activation", async () => {
		const order: string[] = [];
		const flags = flagsPlugin({ beta: true });
		const kernel = boot([
			flags.registration,
			testPlugin("acme.beta", {
				manifest: {
					when: { all: ["acme.flags/flag:beta"] },
					contributes: {
						extensions: {
							"kernel/service": [
								{ id: "svc", title: "Svc", kind: "daemon", startOn: "activation" },
							],
						},
					},
				},
				entry: {
					register: (sdk) => {
						order.push("activate");
						sdk.extensions.implement(KernelService, "svc", {
							start: () => {},
							stop: () => void order.push("service:stop"),
						});
						sdk.onDispose(() => void order.push("dispose"));
					},
					start: () => void order.push("start"),
					stop: () => void order.push("stop"),
				},
			}),
		]);

		await kernel.start();
		await kernel.services.settled();
		order.length = 0;

		flags.set("beta", false);
		await kernel.flush();

		expect(order).toEqual(["service:stop", "stop", "dispose"]);

		order.length = 0;
		flags.set("beta", true);
		await kernel.flush();
		await kernel.services.settled();

		expect(order).toEqual(["activate", "start"]);

		order.length = 0;
		await kernel.stop();

		expect(order).toEqual(["service:stop", "stop", "dispose"]);
	});

	it("awaits an in-flight when-gated stop() during kernel.stop() without invoking stop() a second time", async () => {
		const finishStop = deferred();
		const stop = vi.fn(() => finishStop.promise);
		const flags = flagsPlugin({ beta: true });
		const kernel = boot([
			flags.registration,
			testPlugin("acme.beta", {
				manifest: { when: { all: ["acme.flags/flag:beta"] } },
				entry: { register: () => {}, stop },
			}),
		]);

		await kernel.start();
		flags.set("beta", false);
		await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());

		const stopping = kernel.stop();
		finishStop.resolve();
		await stopping;

		expect(stop).toHaveBeenCalledOnce();
	});

	it("does not activate or start a when-gated plugin if its context key turns true during kernel.stop()", async () => {
		const flags = flagsPlugin({ beta: false });
		const activate = vi.fn();
		const start = vi.fn();
		const kernel = boot([
			flags.registration,
			testPlugin("acme.trigger", {
				entry: {
					register: () => {},
					stop: () => flags.set("beta", true),
				},
			}),
			testPlugin("acme.beta", {
				manifest: { when: { all: ["acme.flags/flag:beta"] } },
				entry: { register: activate, start },
			}),
		]);

		await kernel.start();
		await kernel.stop();

		expect(activate).not.toHaveBeenCalled();
		expect(start).not.toHaveBeenCalled();
	});

	it("drains an in-flight when-gated activation before stopping plugins in reverse dependency order", async () => {
		const finishActivate = deferred();
		const order: string[] = [];
		const CoreStore = defineDomainObject({
			id: "acme.core/store",
			home: "main",
			state: z.object({}),
		});
		const flags = flagsPlugin({ beta: false });
		const kernel = boot([
			flags.registration,
			testPlugin("acme.core", {
				manifest: { domainObjects: [{ id: "store", home: "main" }] },
				definitions: { domainObjects: [CoreStore] },
				entry: {
					register: () => {},
					stop: () => void order.push("stop:core"),
				},
			}),
			testPlugin("acme.beta", {
				manifest: {
					when: { all: ["acme.flags/flag:beta"] },
					requires: { "acme.core/store": "required" },
				},
				entry: {
					register: () => finishActivate.promise,
					start: () => void order.push("start:beta"),
					stop: () => void order.push("stop:beta"),
				},
			}),
		]);

		await kernel.start();
		flags.set("beta", true);
		await vi.waitFor(() => expect(kernel.pluginState("acme.beta")).toBe("activating"));

		const stopping = kernel.stop();
		finishActivate.resolve();
		await stopping;

		expect(order).toEqual(["stop:beta", "stop:core"]);
	});

	it("waits for an in-flight when-gated service stop before running plugin stop() hooks", async () => {
		const finishServiceStop = deferred();
		const order: string[] = [];
		const CoreStore = defineDomainObject({
			id: "acme.core/store",
			home: "main",
			state: z.object({}),
		});
		const flags = flagsPlugin({ beta: true });
		const kernel = boot([
			flags.registration,
			testPlugin("acme.core", {
				manifest: { domainObjects: [{ id: "store", home: "main" }] },
				definitions: { domainObjects: [CoreStore] },
				entry: {
					register: () => {},
					stop: () => void order.push("stop:core"),
				},
			}),
			testPlugin("acme.beta", {
				manifest: {
					when: { all: ["acme.flags/flag:beta"] },
					requires: { "acme.core/store": "required" },
					contributes: {
						extensions: {
							"kernel/service": [
								{ id: "svc", title: "Svc", kind: "daemon", startOn: "activation" },
							],
						},
					},
				},
				entry: {
					register: (sdk) => {
						sdk.extensions.implement(KernelService, "svc", {
							start: () => {},
							stop: async () => {
								order.push("service:stop:begin");
								await finishServiceStop.promise;
								order.push("service:stop:end");
							},
						});
					},
					stop: () => void order.push("stop:beta"),
				},
			}),
		]);

		await kernel.start();
		await kernel.services.settled();

		flags.set("beta", false);
		await vi.waitFor(() => expect(order).toEqual(["service:stop:begin"]));

		const stopping = kernel.stop();
		// Give stop() a chance to proceed if it failed to wait for the in-flight service stop.
		await Promise.resolve();
		await Promise.resolve();
		expect(order).toEqual(["service:stop:begin"]);

		finishServiceStop.resolve();
		await stopping;

		expect(order).toEqual(["service:stop:begin", "service:stop:end", "stop:beta", "stop:core"]);
	});

	it("halts remaining activations and cleans up cleanly when kernel.stop() is called mid-activate()", async () => {
		const finishFirst = deferred();
		const secondActivate = vi.fn();
		const order: string[] = [];
		const kernel = boot([
			testPlugin("acme.first", {
				entry: {
					register: async (sdk) => {
						order.push("register:first:begin");
						sdk.onDispose(() => void order.push("dispose:first"));
						await finishFirst.promise;
						order.push("register:first:end");
					},
					start: () => void order.push("start:first"),
					stop: () => void order.push("stop:first"),
				},
			}),
			testPlugin("acme.second", {
				entry: {
					register: secondActivate,
				},
			}),
		]);

		const starting = kernel.start();
		await vi.waitFor(() => expect(kernel.pluginState("acme.first")).toBe("activating"));

		const stopping = kernel.stop();
		finishFirst.resolve();
		await Promise.all([starting, stopping]);

		expect(secondActivate).not.toHaveBeenCalled();
		expect(order).toEqual([
			"register:first:begin",
			"register:first:end",
			"stop:first",
			"dispose:first",
		]);
		expect(kernel.pluginState("acme.first")).toBe("resolved");
		expect(kernel.pluginState("acme.second")).toBe("resolved");
	});
});
