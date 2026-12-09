/**
 * kilo.environments in main: one bundled conda bridge serving the person's
 * conda environments (`kilo.environments/conda`, the conda agent tools) and
 * plugin-owned ones (`kilo.environments/conda-runtime`, and through it
 * llama.cpp for the Local Model Server).
 *
 * Ownership and lifecycle:
 * - The bridge process belongs to the `bridge` kernel service (`first-use`):
 *   every `conda` method asks `kernel/services` to start it, which spawns and
 *   health-checks it once; stopping the service (quit, or a restart from
 *   Diagnostics) releases the process, and the next call starts a new one.
 *   The backend also respawns a bridge that exits on its own, so a failed
 *   start never blocks a later call.
 * - Windows ARM64 gives `conda-runtime` a second bridge with
 *   `CONDA_SUBDIR=win-arm64` (conda has no per-request subdir); elsewhere both
 *   domain objects share one. The runtime's bridge starts only when an
 *   environment must be created, whatever the flag says.
 * - `conda.status` is `disabled` while the kernel's `environments-feature`
 *   flag is off, `unavailable` when no bridge payload is found (looked up
 *   once, when the flag first turns on), else `ready`; methods and tools
 *   refuse unless `ready`. The agent sees no conda tools while it is not
 *   (the `kilo.core/chat-config` contribution's `disableTools`).
 * - Writes are serialised and reads cached by one `JobQueue`, whose progress
 *   events are `conda`'s `job-progress`.
 * - Every chat is created with origin's ask rules for mutating conda-family
 *   commands run through `bash` (`chat-config` permissions); the mutating
 *   conda tools ask through their own `approval`.
 * - A conda tool failure that is a package-policy block or an Anaconda
 *   sign-in refusal is reported as `environment-policy-blocked` through
 *   `kernel/telemetry` (counts and policy ids only) and rethrown unchanged.
 * - `conda.setup.open` asks kilo.shell's `navigation` to open the settings
 *   section; without kilo.shell it opens nothing.
 * - The `kilo.local-inference/llama-runtime` contribution `conda` installs
 *   llama.cpp into the `local-inference-llama` runtime environment, whatever
 *   the flag says.
 * - kilo.core, kilo.shell, kilo.chat and kilo.local-inference are optional:
 *   their domain objects are looked up per call, and contributions to their
 *   points simply go unused without them.
 */
import {
	definePlugin,
	KernelDialogs,
	KernelError,
	KernelFlags,
	KernelService,
	KernelServices,
	KernelTelemetry,
	mainHost,
	type PluginEntry,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import { ChatConfigPoint, Tool } from "@kilo-desktop/plugin-core/contracts";
import { LlamaRuntime } from "@kilo-desktop/plugin-local-inference/contracts";
import { Navigation } from "@kilo-desktop/plugin-shell/contracts";

import {
	BRIDGE_SERVICE_KEY,
	Conda,
	CONDA_CHAT_CONFIG,
	CONDA_LLAMA_RUNTIME,
	CondaRuntime as CondaRuntimeDomain,
	ENVIRONMENTS_FLAG,
	ENVIRONMENTS_SETTINGS_SECTION,
	type CondaStatus,
} from "../contracts/index";
import { buildCondaCliPermissionRules, condaToolName } from "../shared/conda-permissions";
import { createCondaService, type CondaMethods } from "./conda-service";
import { JobQueue } from "./job-queue";
import { condaLlamaRuntime } from "./llama-runtime";
import type { CondaBackend } from "./providers/conda/CondaBackend";
import { CondaRuntime } from "./providers/conda/CondaRuntime";
import {
	type BridgeLaunchInfo,
	resolveBridgeLaunchInfo,
} from "./providers/conda/resolveBridgePath";
import {
	bridgePreferences,
	pluginBridgeEnvironment,
	SharedCondaBridge,
	type CondaBridge,
} from "./providers/conda/SharedCondaBridge";
import { condaTools, POLICY_CARD_INSTRUCTION } from "./tools";

export interface EnvironmentsMainOptions {
	/** Finds the bundled bridge; defaults to the plugin's `resources/bridge` (or `BRIDGE_PAYLOAD`). */
	readonly resolveBridge?: (sdk: PluginSdk) => BridgeLaunchInfo | null;
	/** Creates a bridge holder (tests pass a fake conda runner). */
	readonly createBridge?: (
		sdk: PluginSdk,
		options: {
			readonly resolveBridge: () => BridgeLaunchInfo | null;
			readonly environment?: Readonly<Record<string, string>>;
		},
	) => CondaBridge;
	readonly platform?: NodeJS.Platform;
	readonly arch?: NodeJS.Architecture;
	/** Where plugin-owned environments live; defaults to `~/.kilo-desktop/conda`. */
	readonly condaFilesRoot?: string;
	/**
	 * The bridge's own Sentry DSN (`BRIDGE_SENTRY_DSN`), a build-time constant
	 * per release track. The bridge sends only while `BRIDGE_TELEMETRY_ENABLED`
	 * (data-collection consent) is on.
	 */
	readonly sentryDsn?: string;
	/** How the llama.cpp runtime describes this machine and checks the installed server (tests). */
	readonly llama?: Omit<Parameters<typeof condaLlamaRuntime>[0], "conda" | "logger">;
}

const UNAVAILABLE_MESSAGES: Readonly<Record<Exclude<CondaStatus, "ready">, string>> = {
	disabled: "Conda Environments is not enabled for this account.",
	unavailable: "Conda Environments is unavailable: the conda bridge payload was not found.",
};

function defaultResolveBridge(sdk: PluginSdk): BridgeLaunchInfo | null {
	const assets = mainHost(sdk).assets;
	let bridgeDir: string | undefined;
	try {
		bridgeDir = assets?.resolve("resources/bridge");
	} catch {
		bridgeDir = undefined;
	}
	return resolveBridgeLaunchInfo({ bridgeDir });
}

/** A backend that acquires the bridge on each call, so a released bridge is replaced. */
function bridgeBackend(bridge: CondaBridge): CondaBackend {
	return new Proxy({} as CondaBackend, {
		get:
			(_target, method: string) =>
			(...args: unknown[]) =>
				(bridge.acquire() as unknown as Record<string, (...input: unknown[]) => unknown>)[method]!(
					...args,
				),
	});
}

export function createEnvironmentsMainEntry(options: EnvironmentsMainOptions = {}): PluginEntry {
	return definePlugin({
		register(sdk) {
			const host = mainHost(sdk);
			let launch: BridgeLaunchInfo | null | undefined;
			const resolveLaunch = () => {
				if (launch === undefined) {
					launch = (options.resolveBridge ?? defaultResolveBridge)(sdk);
					if (!launch) sdk.logger.warn("The conda bridge payload was not found.");
				}
				return launch;
			};
			const createBridge =
				options.createBridge ??
				((bridgeSdk, bridgeOptions) =>
					new SharedCondaBridge({
						resolveBridge: bridgeOptions.resolveBridge,
						logger: bridgeSdk.logger,
						preferences: bridgePreferences(bridgeSdk),
						...(bridgeOptions.environment ? { environment: bridgeOptions.environment } : {}),
					}));

			const sentryEnvironment = options.sentryDsn
				? { BRIDGE_SENTRY_DSN: options.sentryDsn }
				: undefined;
			let bridge!: CondaBridge;
			let methods!: CondaMethods;
			const conda = sdk.domainObjects.provide(Conda, (ctx) => {
				bridge = createBridge(
					{ ...sdk, domainObjects: { ...sdk.domainObjects, ...ctx.domainObjects } },
					{
						resolveBridge: resolveLaunch,
						...(sentryEnvironment ? { environment: sentryEnvironment } : {}),
					},
				);
				ctx.onDispose(() => bridge.dispose());

				const queue = new JobQueue({
					emit: (event) => ctx.emit("job-progress", event),
					logger: ctx.logger,
				});
				ctx.onDispose(() => queue.dispose());
				const service = createCondaService({
					backend: bridgeBackend(bridge),
					queue,
					storageDir: () => host.storage.dir,
					pickFile: async () => {
						const dialogs = ctx.domainObjects.get(KernelDialogs);
						if (!dialogs) return null;
						const { paths } = await dialogs.methods.open({
							filters: [{ name: "Environment files", extensions: ["yml", "yaml"] }],
						});
						return paths[0] ?? null;
					},
				});
				ctx.onDispose(() => service.dispose());

				const flagOn = () =>
					ctx.domainObjects.get(KernelFlags)?.getState().flags[ENVIRONMENTS_FLAG]?.value === true;
				const currentStatus = (): CondaStatus => {
					if (!flagOn()) return "disabled";
					return resolveLaunch() ? "ready" : "unavailable";
				};

				const startBridge = async () => {
					const services = ctx.domainObjects.get(KernelServices);
					if (!services) return;
					// A failed start is reported by the service; the call still gets its
					// own chance, since the backend spawns a bridge on demand.
					await services.methods.ensureStarted({ key: BRIDGE_SERVICE_KEY }).catch(() => undefined);
				};

				const assertReady = () => {
					const status = ctx.state.status;
					if (status !== "ready") {
						throw new KernelError("UNAVAILABLE", UNAVAILABLE_MESSAGES[status]);
					}
				};
				methods = Object.fromEntries(
					Object.entries(service)
						.filter(([name]) => name !== "dispose")
						.map(([name, method]) => [
							name,
							async (input: unknown, caller: unknown) => {
								assertReady();
								await startBridge();
								return (method as (input: unknown, caller: unknown) => unknown)(input, caller);
							},
						]),
				) as unknown as CondaMethods;

				return {
					initialState: { status: currentStatus() },
					methods,
					start() {
						const follow = () => {
							const status = currentStatus();
							if (status !== ctx.state.status) ctx.setState({ status });
						};
						const flags = ctx.domainObjects.get(KernelFlags);
						if (flags) ctx.onDispose(flags.subscribe(follow));
					},
				};
			});
			void conda;

			const runtimeEnvironment = pluginBridgeEnvironment(
				options.platform ?? process.platform,
				options.arch ?? process.arch,
			);
			let runtime!: CondaRuntime;
			sdk.domainObjects.provide(CondaRuntimeDomain, (ctx) => {
				const runtimeBridge = runtimeEnvironment
					? createBridge(
							{ ...sdk, domainObjects: { ...sdk.domainObjects, ...ctx.domainObjects } },
							{
								resolveBridge: resolveLaunch,
								environment: { ...sentryEnvironment, ...runtimeEnvironment },
							},
						)
					: bridge;
				if (runtimeBridge !== bridge) ctx.onDispose(() => runtimeBridge.dispose());
				runtime = new CondaRuntime({
					bridge: runtimeBridge,
					logger: ctx.logger,
					...(options.platform ? { platform: options.platform } : {}),
					...(options.condaFilesRoot ? { condaFilesRoot: options.condaFilesRoot } : {}),
				});
				return {
					initialState: {},
					methods: { ensureEnvironment: (input) => runtime.ensureEnvironment(input) },
				};
			});

			sdk.extensions.implement(KernelService, "bridge", {
				start: () => bridge.acquire().warmUp(),
				stop: () => bridge.release(),
			});

			const tools = condaTools({
				conda: () => methods,
				track: (event, data) => {
					try {
						void sdk.domainObjects
							.get(KernelTelemetry)
							?.methods.track({ event, data })
							.catch(() => undefined);
					} catch {
						// Tracking is best effort, including while the plugin deactivates.
					}
				},
				openSettings: async () => {
					await sdk.domainObjects
						.get(Navigation)
						?.methods.openSettings({ section: ENVIRONMENTS_SETTINGS_SECTION });
				},
			});
			for (const [id, tool] of Object.entries(tools)) sdk.extensions.implement(Tool, id, tool);

			const toolNames = Object.keys(tools).map(condaToolName);
			const cliRules = buildCondaCliPermissionRules();
			sdk.extensions.implement(ChatConfigPoint, CONDA_CHAT_CONFIG, {
				configure: () => ({
					permissions: cliRules,
					instructions: [POLICY_CARD_INSTRUCTION],
					...(conda.state.status === "ready" ? {} : { disableTools: toolNames }),
				}),
			});

			sdk.extensions.implement(
				LlamaRuntime,
				CONDA_LLAMA_RUNTIME,
				condaLlamaRuntime({
					conda: {
						ensureEnvironment: (input) =>
							runtime.ensureEnvironment({
								name: input.name,
								packages: [...input.packages],
								...(input.channels ? { channels: [...input.channels] } : {}),
							}),
						executable: (prefixPath, name) => runtime.executable(prefixPath, name),
					},
					logger: sdk.logger,
					...options.llama,
				}),
			);
		},
	});
}
