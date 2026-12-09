/**
 * kilo.local-inference in main: the Local Model Server — GGUF models served by
 * one managed llama.cpp router behind an OpenAI-compatible proxy, offered to
 * Kilo as the `kilo-desktop-model-server` AI provider.
 *
 * Ownership and lifecycle:
 * - `LocalInferenceService` reconciles the registry (kv `models`, origin's),
 *   the router, the proxy and the provider entry, as in origin. Activation
 *   refreshes the registry and publishes the entry (the proxy listens, no
 *   process yet), so kilo.core's first config sync already has it.
 * - The router process belongs to the `router` kernel service
 *   (`window-shown`, its own restart): starting it lets the service run the
 *   router when models are registered; stopping it (quit, or a restart from
 *   Diagnostics) stops the router and the proxy. `prepare`, `connect` and the
 *   proxy's model loads ask `kernel/services` for it first, so a failed start
 *   shows in Diagnostics. llama.cpp comes from `LOCAL_LLAMA_SERVER_PATH`, else
 *   the `kilo.local-inference/llama-runtime` contributions (e.g.
 *   kilo.environments' conda environment), read per start.
 * - The provider entry and the router's API key (its env) are one
 *   `kilo.core/ai-provider` source; kilo.core writes the config and restarts
 *   the server, so nothing here re-registers when the router restarts.
 * - Origin's single domain object is split in two, its methods kept:
 *   `local-models` (installed models) and `model-server` (status, catalog
 *   downloads and the catalog's access). One `sync` mirrors the service's
 *   state into both.
 * - Every implemented `kilo.local-inference/model-catalog` contribution is a
 *   catalog, keyed by its contribution key and followed live: a catalog's
 *   cached list is dropped whenever it calls back (its account changed), and
 *   `model-server.catalogs` shows each one's title and access, highest
 *   priority first. Catalog methods and downloads without a `source` use the
 *   first catalog. The catalog UI is behind the `local-model-catalog` flag (in
 *   the window).
 * - `kilo.local-inference/launch-recipe` contributions are asked, by
 *   priority, for each model's recipe whenever presets render; their flags
 *   and sampling sit under the person's model settings. A contribution
 *   calling back reconciles the router, which restarts only when a preset
 *   changed.
 * - The `settings.open` agent tool asks kilo.shell's `navigation` to open the
 *   section (a no-op without kilo.shell).
 * - Origin's saved registry and downloaded models are taken over once
 *   (`import-origin`); Anaconda Desktop's models are imported once by the
 *   `import` task.
 */
import path from "node:path";

import {
	definePlugin,
	KernelError,
	KernelService,
	KernelServices,
	mainHost,
	type Contribution,
	type PluginEntry,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import { AiProviderPoint, Tool } from "@kilo-desktop/plugin-core/contracts";
import { Navigation } from "@kilo-desktop/plugin-shell/contracts";

import {
	LlamaRuntime,
	LOCAL_AI_PROVIDER_ID,
	LOCAL_MODEL_SERVER_CONTRIBUTION,
	LOCAL_MODEL_SERVER_SETTINGS_SECTION,
	LocalModels,
	ModelCatalogPoint,
	ModelLaunchRecipePoint,
	modelLaunchRecipeSchema,
	ModelServer,
	ROUTER_SERVICE_KEY,
	type LocalModel,
	type LocalModelsState,
	type ModelCatalogAccess,
	type ModelCatalogSource,
	type ModelCatalogSummary,
	type ModelLaunchRecipe,
	type ModelServerState,
} from "../contracts";
import { isAppManagedLlamaFlag, type LocalModelSettings } from "../shared/settings/model-settings";
import { ModelCatalogService, type CatalogSourceEntry } from "./catalog/ModelCatalogService";
import { ModelDownloadManager } from "./catalog/ModelDownloadManager";
import { importOriginLocalInference, type OriginLocalInferenceStore } from "./import-origin";
import { LocalInferenceService } from "./inference/LocalInferenceService";
import { importAnacondaDesktopModels } from "./integrations/anaconda-desktop";
import { createKiloProvider } from "./kilo-provider";
import { LocalModelRegistry } from "./models/LocalModelRegistry";
import { allocateLoopbackPort } from "./runtime/allocatePort";
import { LlamaRouterManager, type LlamaRouterManagerOptions } from "./runtime/LlamaRouterManager";
import { LocalChatProxy, type LocalChatProxyOptions } from "./runtime/LocalChatProxy";
import { resolveLlamaExecutable } from "./runtime/llamaRuntime";
import { createHardwareProfileReader, type HardwareProfileReader } from "./system/hardware-profile";
import {
	createLocalInferenceUsageCollector,
	type LocalInferenceUsageCollector,
} from "./system/resourceUsage";
import { localInferenceTools } from "./tools";

type Router = ConstructorParameters<typeof LocalInferenceService>[0]["router"];
type Proxy = ConstructorParameters<typeof LocalInferenceService>[0]["proxy"];

export interface LocalInferenceMainOptions {
	/** Origin's storage folder, whose registry and models are taken over once. */
	readonly originStorageDir?: (storageDir: string) => string;
	readonly createRouter?: (options: LlamaRouterManagerOptions) => Router;
	readonly createProxy?: (options: LocalChatProxyOptions) => Proxy;
	readonly hardwareProfile?: HardwareProfileReader;
	readonly usage?: () => LocalInferenceUsageCollector;
	readonly importAnacondaDesktopModels?: typeof importAnacondaDesktopModels;
	readonly networkInterfaces?: ConstructorParameters<
		typeof LocalInferenceService
	>[0]["networkInterfaces"];
}

const SIGN_IN_UNAVAILABLE = "Sign-in is unavailable.";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const asKernelError = (error: unknown) =>
	error instanceof KernelError ? error : new KernelError("BUSINESS", errorMessage(error));

async function guarded<T>(operation: () => Promise<T> | T): Promise<T> {
	try {
		return await operation();
	} catch (error) {
		throw asKernelError(error);
	}
}

type CatalogContribution = Contribution<typeof ModelCatalogPoint> & {
	readonly implementation: ModelCatalogSource;
};

const isImplemented = <T extends { readonly implementation?: unknown }>(
	contribution: T,
): contribution is T & { readonly implementation: NonNullable<T["implementation"]> } =>
	contribution.implementation !== undefined;

function accessOf(source: ModelCatalogSource): ModelCatalogAccess {
	try {
		return source.access();
	} catch (error) {
		return { status: "error", reason: errorMessage(error) };
	}
}

/**
 * Every implemented `model-catalog` contribution, highest priority first,
 * followed live: `onChange(key)` runs when one calls back, and `onChange()`
 * when the set of catalogs changes.
 */
function followCatalogs(sdk: PluginSdk, onChange: (key?: string) => void) {
	let catalogs: CatalogContribution[] = [];
	const stopFollowingSources = new Map<string, () => void>();
	const choose = () => {
		const next = sdk.extensions.list(ModelCatalogPoint).filter(isImplemented);
		const same =
			next.length === catalogs.length &&
			next.every(
				(contribution, index) =>
					contribution.key === catalogs[index]?.key &&
					contribution.implementation === catalogs[index]?.implementation,
			);
		if (same) return;
		for (const stop of stopFollowingSources.values()) stop();
		stopFollowingSources.clear();
		catalogs = next;
		for (const contribution of next) {
			const stop = contribution.implementation.subscribe?.(() => onChange(contribution.key));
			if (stop) stopFollowingSources.set(contribution.key, stop);
		}
		onChange();
	};
	choose();
	const stopFollowingPoint = sdk.extensions.subscribe(ModelCatalogPoint, choose);
	return {
		/** The catalog `key` names, or the first one without a key. */
		resolve: (key: string | undefined): CatalogSourceEntry | null => {
			const contribution =
				key === undefined ? catalogs[0] : catalogs.find((entry) => entry.key === key);
			return contribution ? { key: contribution.key, source: contribution.implementation } : null;
		},
		state: (): ModelCatalogSummary[] =>
			catalogs.map((contribution) => ({
				source: contribution.key,
				title: contribution.metadata.title,
				...(contribution.metadata.icon ? { icon: contribution.metadata.icon } : {}),
				access: accessOf(contribution.implementation),
			})),
		dispose: () => {
			stopFollowingPoint();
			for (const stop of stopFollowingSources.values()) stop();
		},
	};
}

/**
 * The `launch-recipe` contributions by priority, followed live: `onChange`
 * runs when they change or one calls back.
 */
function followLaunchRecipes(sdk: PluginSdk, onChange: () => void) {
	let stopFollowingSources: (() => void)[] = [];
	const follow = () => {
		for (const stop of stopFollowingSources) stop();
		stopFollowingSources = sdk.extensions
			.list(ModelLaunchRecipePoint)
			.filter(isImplemented)
			.flatMap((contribution) => {
				const stop = contribution.implementation.subscribe?.(onChange);
				return stop ? [stop] : [];
			});
	};
	follow();
	const stopFollowingPoint = sdk.extensions.subscribe(ModelLaunchRecipePoint, () => {
		follow();
		onChange();
	});
	return {
		recipeFor: (model: LocalModel): ModelLaunchRecipe | null => {
			for (const contribution of sdk.extensions.list(ModelLaunchRecipePoint)) {
				if (!contribution.implementation) continue;
				try {
					const recipe = contribution.implementation.recipeFor(model);
					if (!recipe) continue;
					const parsed = modelLaunchRecipeSchema.safeParse(recipe);
					if (parsed.success) return parsed.data;
					sdk.logger.warn(
						`Launch recipe "${contribution.key}" returned an invalid recipe for "${model.id}": ${parsed.error.message}`,
					);
				} catch (error) {
					sdk.logger.warn(
						`Launch recipe "${contribution.key}" failed for "${model.id}": ${errorMessage(error)}`,
					);
				}
			}
			return null;
		},
		dispose: () => {
			stopFollowingPoint();
			for (const stop of stopFollowingSources) stop();
		},
	};
}

/** The person's settings over the model's recipe sampling defaults. */
function withRecipeSampling(
	settings: LocalModelSettings | undefined,
	recipe: ModelLaunchRecipe | null,
): LocalModelSettings | undefined {
	if (!recipe?.sampling) return settings;
	return { ...recipe.sampling, ...settings };
}

/** llama.cpp from `LOCAL_LLAMA_SERVER_PATH`, else the `llama-runtime` contributions by priority. */
function resolveExecutable(sdk: PluginSdk): Promise<string> {
	const overridePath = process.env["LOCAL_LLAMA_SERVER_PATH"];
	return resolveLlamaExecutable({
		runtimes: sdk.extensions
			.list(LlamaRuntime)
			.filter(isImplemented)
			.map((contribution) => ({
				title: contribution.metadata.title,
				resolveExecutable: () => contribution.implementation.resolveExecutable(),
			})),
		logger: sdk.logger,
		...(overridePath ? { overridePath } : {}),
	});
}

export function createLocalInferenceMainEntry(
	options: LocalInferenceMainOptions = {},
): PluginEntry {
	let runImport: (() => Promise<void>) | undefined;
	let teardown: (() => Promise<void>) | undefined;

	return definePlugin({
		async register(sdk) {
			let activationStopped = false;
			let disposed = false;
			runImport = undefined;
			teardown = undefined;
			const host = mainHost(sdk);
			const storageDir = host.storage.dir;
			const modelsDir = path.join(storageDir, "models");
			const store = host.storage.kv<OriginLocalInferenceStore>({
				namespace: "models",
				defaults: { models: [] },
			});
			const originDir = options.originStorageDir?.(storageDir);
			if (originDir) {
				await importOriginLocalInference({ originDir, storageDir, store }).catch((error) =>
					sdk.logger.warn(
						`Could not import local models from ${originDir}; will try again next launch: ${errorMessage(error)}`,
					),
				);
			}
			const registry = new LocalModelRegistry(store);

			let sync = () => {};
			const ensureRouter = async () => {
				// A failed start shows in Diagnostics; the caller still gets the service's own answer.
				await sdk.domainObjects
					.get(KernelServices)
					?.methods.ensureStarted({ key: ROUTER_SERVICE_KEY })
					.catch(() => undefined);
			};

			const launchRecipes = followLaunchRecipes(sdk, () => {
				sync();
				void service.reconcile().catch(() => undefined);
			});
			sdk.onDispose(() => launchRecipes.dispose());
			const routerOptions: LlamaRouterManagerOptions = {
				storageDir,
				launchRecipe: (model) => launchRecipes.recipeFor(model),
				resolveExecutable: () => resolveExecutable(sdk),
				allocatePort: allocateLoopbackPort,
				fetch: host.net.fetch,
				logger: sdk.logger,
				onStatusChange: () => sync(),
			};
			const router = (options.createRouter ?? ((o) => new LlamaRouterManager(o)))(routerOptions);
			const modelFor = (modelId: string) => registry.list().find((model) => model.id === modelId);
			const settingsFor = (modelId: string) => modelFor(modelId)?.settings;
			const samplingFor = (modelId: string) => {
				const model = modelFor(modelId);
				return model
					? withRecipeSampling(model.settings, launchRecipes.recipeFor(model))
					: undefined;
			};
			const proxyOptions: LocalChatProxyOptions = {
				apiKey: router.apiKey,
				allocatePort: allocateLoopbackPort,
				fetch: host.net.fetch,
				logger: sdk.logger,
				prepareModel: async (modelId) => {
					await ensureRouter();
					await service.prepareModel(modelId);
				},
				getSamplingSettings: samplingFor,
				getIncludeKiloContext: (modelId) => settingsFor(modelId)?.includeKiloContext,
			};
			const proxy = (options.createProxy ?? ((o) => new LocalChatProxy(o)))(proxyOptions);
			const provider = createKiloProvider(() => router.apiKey);
			const service = new LocalInferenceService({
				registry,
				managedModelsDir: modelsDir,
				...(originDir ? { originModelsDir: path.join(originDir, "models") } : {}),
				router,
				proxy,
				getKilo: () => provider.kilo,
				emit: () => sync(),
				logger: sdk.logger,
				startHalted: true,
				...(options.networkInterfaces ? { networkInterfaces: options.networkInterfaces } : {}),
			});
			const usage = (options.usage ?? createLocalInferenceUsageCollector)();
			const hardware = options.hardwareProfile ?? createHardwareProfileReader();
			const catalog = new ModelCatalogService(
				(key) => catalogSources.resolve(key),
				() => hardware.read(),
			);
			const catalogSources = followCatalogs(sdk, (key) => {
				catalog.invalidate(key);
				sync();
			});
			sdk.onDispose(() => catalogSources.dispose());
			/** The catalog a request names, or the first; `key` is stable across catalog changes. */
			const catalogFor = (input: { source?: string | undefined } | undefined) =>
				catalogSources.resolve(input?.source);
			const withSource = <T extends { source?: string | undefined }>(input: T): T => {
				if (input.source !== undefined) return input;
				const first = catalogSources.resolve(undefined);
				return first ? { ...input, source: first.key } : input;
			};
			const downloads = new ModelDownloadManager({
				modelsDir,
				fetch: host.net.fetch,
				resolveArtifact: (identity) => catalog.resolveArtifact(identity),
				resolveDownloadUrl: (artifact, signal, file) => catalog.downloadUrl(artifact, signal, file),
				addModel: (input) => service.add(input),
				emit: () => sync(),
				logger: sdk.logger,
			});

			const withLaunchRecipe = (model: LocalModel): LocalModel => {
				const recipe = launchRecipes.recipeFor(model);
				if (!recipe) return model;
				const llamaFlags = Object.fromEntries(
					Object.entries(recipe.llamaFlags ?? {}).filter(([key]) => !isAppManagedLlamaFlag(key)),
				);
				return {
					...model,
					launchRecipe: {
						...recipe,
						llamaFlags,
					},
				};
			};
			const listModelsWithRecipes = (): LocalModel[] => service.list().map(withLaunchRecipe);
			const modelsSnapshot = (): LocalModelsState => ({ models: listModelsWithRecipes() });
			const serverSnapshot = (): ModelServerState => ({
				status: service.status,
				downloads: downloads.list(),
				catalogs: catalogSources.state(),
			});
			const models = sdk.domainObjects.provide(LocalModels, () => ({
				initialState: modelsSnapshot(),
				methods: {
					listModels: () => listModelsWithRecipes(),
					addModel: (input) => guarded(async () => withLaunchRecipe(await service.add(input))),
					removeModel: async ({ id, mode }) => {
						const removed = await guarded(() => service.remove(id, mode));
						if (!removed) throw new KernelError("NOT_FOUND", "Local model not found.");
						return { ok: true as const };
					},
					updateModel: ({ id, settings }) =>
						guarded(async () => {
							try {
								return withLaunchRecipe(await service.update(id, settings));
							} catch (error) {
								if (errorMessage(error) === "Local model not found.") {
									throw new KernelError("NOT_FOUND", "Local model not found.");
								}
								throw error;
							}
						}),
				},
			}));
			const server = sdk.domainObjects.provide(ModelServer, () => ({
				initialState: serverSnapshot(),
				methods: {
					status: () => service.status,
					prepare: async ({ modelId }) => {
						try {
							await ensureRouter();
							await service.prepareModel(modelId);
							return { ok: true as const };
						} catch (error) {
							sdk.logger.warn(`Could not prepare local model "${modelId}": ${errorMessage(error)}`);
							throw new KernelError("BUSINESS", "The local model could not be prepared.");
						}
					},
					connect: () =>
						guarded(async () => {
							await ensureRouter();
							await service.connect();
							return { ok: true as const };
						}),
					disconnect: () =>
						guarded(async () => {
							await service.disconnect();
							return { ok: true as const };
						}),
					retry: () => {
						service.retry();
						return { ok: true as const };
					},
					settings: () => service.serverSettings(),
					updateSettings: (input) => guarded(() => service.updateServerSettings(input)),
					usage: () => usage.read(),
					hardwareProfile: () => hardware.read(),
					listCatalog: (input) => guarded(() => catalog.list(input?.source)),
					resolveCatalogAccess: async (input) => {
						await guarded(() => catalogFor(input)?.source.resolveAccess?.());
					},
					signInToCatalog: async (input) => {
						const source = catalogFor(input)?.source;
						if (!source?.signIn) return { ok: false as const, reason: SIGN_IN_UNAVAILABLE };
						return guarded(() => source.signIn!());
					},
					cancelCatalogSignIn: async (input) => {
						await guarded(() => catalogFor(input)?.source.cancelSignIn?.());
					},
					listDownloads: () => downloads.list(),
					startDownload: (input) => guarded(() => downloads.start(withSource(input))),
					cancelDownload: (input) => guarded(() => downloads.cancel(withSource(input))),
				},
			}));
			sync = () => {
				models.setState(modelsSnapshot());
				server.setState(serverSnapshot());
			};

			sdk.extensions.implement(AiProviderPoint, LOCAL_MODEL_SERVER_CONTRIBUTION, provider.source);
			sdk.extensions.implement(KernelService, "router", {
				start: () => service.start(),
				stop: () => service.stop(),
			});
			const importModels = options.importAnacondaDesktopModels ?? importAnacondaDesktopModels;
			runImport = async () => {
				if (activationStopped || registry.isAnacondaDesktopModelsImported()) return;
				try {
					await importModels(
						(input) => (activationStopped ? Promise.resolve() : service.add(input)),
						sdk.logger,
					);
					if (!activationStopped) registry.setAnacondaDesktopModelsImported(true);
				} catch (error) {
					sdk.logger.error(`Failed to import Anaconda Desktop models: ${errorMessage(error)}`);
				}
			};
			const tools = localInferenceTools({
				openSettings: async () => {
					await sdk.domainObjects
						.get(Navigation)
						?.methods.openSettings({ section: LOCAL_MODEL_SERVER_SETTINGS_SECTION });
				},
			});
			for (const [id, tool] of Object.entries(tools)) {
				sdk.extensions.implement(Tool, id, tool);
			}

			const disposeAll = async () => {
				if (disposed) return;
				disposed = true;
				activationStopped = true;
				usage.dispose();
				await downloads.dispose();
				service.dispose();
			};
			teardown = disposeAll;
			sdk.onDispose(() => {
				if (!disposed) void disposeAll();
			});

			try {
				await downloads.initialize();
				await registry.adoptLegacyManagedFiles(modelsDir);
			} catch (error) {
				sdk.logger.warn(`Could not prepare the local models folder: ${errorMessage(error)}`);
			}
			await service.initialize().catch((error) => {
				sdk.logger.error(`Local inference initialization failed: ${errorMessage(error)}`);
			});
			sync();
			sdk.logger.info(`Local inference publishes the "${LOCAL_AI_PROVIDER_ID}" provider.`);
		},
		async start() {
			await runImport?.();
		},
		async stop() {
			runImport = undefined;
			const dispose = teardown;
			teardown = undefined;
			await dispose?.();
		},
	});
}
