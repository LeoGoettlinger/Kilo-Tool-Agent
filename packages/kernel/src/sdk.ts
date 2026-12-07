import { DisposableScope, type Disposer } from "./disposables";
import type { AnyDomainObject } from "./domain-object";
import type {
	DomainObjectHandle,
	DomainObjectImpl,
	DomainObjectProvider,
	DomainObjectRegistry,
	DomainObjectSubscriber,
	DomainObjectTracker,
} from "./domain-object-registry";
import { KernelError } from "./errors";
import type {
	AnyExtensionPoint,
	ContributionEntry,
	DecisionHandler,
	ExtensionPointDefinition,
	ImplementationOf,
} from "./extension-point";
import type {
	Contribution,
	DecisionOutcome,
	ExclusiveResolution,
	ExtensionRegistry,
} from "./extension-registry";
import { qualify, type QualifiedId } from "./ids";
import type { PluginManifest } from "./manifest";
import type { PortHandler, PortRegistry } from "./ports";
import type { ObjectRef } from "./object-type";
import type { KernelTransport } from "./transport";
import type { ContextKeyStore, WhenExpression } from "./when";

export interface KernelLogger {
	debug(message: string, ...details: unknown[]): void;
	info(message: string, ...details: unknown[]): void;
	warn(message: string, ...details: unknown[]): void;
	error(message: string, ...details: unknown[]): void;
}

export const SILENT_LOGGER: KernelLogger = {
	debug: () => {},
	info: () => {},
	warn: () => {},
	error: () => {},
};

export interface ContributionHandle {
	readonly key: QualifiedId;
	update(patch: Readonly<Record<string, unknown>>): void;
	remove(): void;
}

export type DecisionInputOf<TPoint> =
	ImplementationOf<TPoint> extends DecisionHandler<infer TInput> ? TInput : never;

export interface PluginExtensions {
	/** Binds code to one of this plugin's contributions. */
	implement<TPoint extends AnyExtensionPoint>(
		point: TPoint,
		id: string,
		implementation: ImplementationOf<TPoint>,
	): () => void;
	/**
	 * Binds code to one of this plugin's contributions with a context scoped to
	 * that contribution: domain object subscriptions are attributed to the
	 * contribution and disposed automatically when it is unbound.
	 */
	implementWith<TPoint extends AnyExtensionPoint>(
		point: TPoint,
		id: string,
		factory: (ctx: ContributionContext) => ImplementationOf<TPoint>,
	): () => void;
	/** Adds a runtime contribution (validated like a manifest entry). */
	add<TPoint extends AnyExtensionPoint>(
		point: TPoint,
		entry: ContributionEntry<TPoint>,
		implementation?: ImplementationOf<TPoint>,
	): ContributionHandle;
	list<TPoint extends AnyExtensionPoint>(point: TPoint): readonly Contribution<TPoint>[];
	exclusive<TPoint extends AnyExtensionPoint>(point: TPoint): ExclusiveResolution<TPoint>;
	subscribe(point: AnyExtensionPoint, listener: () => void): () => void;
	/** Runs a decision point this plugin owns. */
	decide<TPoint extends ExtensionPointDefinition<unknown, DecisionHandler<never>, "decision">>(
		point: TPoint,
		input: DecisionInputOf<TPoint>,
	): Promise<DecisionOutcome>;
}

/** Read/call/track access to domain objects (everything except providing new ones). */
export interface DomainObjectAccess {
	get<TDomain extends AnyDomainObject>(domain: TDomain): DomainObjectHandle<TDomain> | null;
	track<TDomain extends AnyDomainObject>(
		domain: TDomain,
		tracker: DomainObjectTracker<TDomain>,
	): () => void;
	/** Resolves a reference through the collection that owns its object type; `null` when gone. */
	resolve(reference: ObjectRef): unknown;
}

/** A domain object implementation returned by a factory, with an optional post-registration `start` hook. */
export interface ActiveDomainObjectImpl<
	TDomain extends AnyDomainObject,
> extends DomainObjectImpl<TDomain> {
	/** Runs immediately after the domain object is registered with `initialState`. */
	readonly start?: () => void;
}

/** Rejects any disposer whose return type includes a `PromiseLike` (including unions). */
type SyncDisposer<R> = () => [Extract<R, PromiseLike<unknown>>] extends [never] ? R : never;

/** Scoped context given to an active domain object factory. */
export interface DomainObjectContext<
	TDomain extends AnyDomainObject,
> extends DomainObjectProvider<TDomain> {
	readonly domainId: TDomain["id"];
	readonly pluginId: string;
	readonly process: "main" | "renderer";
	readonly windowId?: string;
	readonly domainObjects: DomainObjectAccess;
	readonly extensions: PluginExtensions;
	readonly context: PluginContext;
	readonly logger: KernelLogger;
	readonly host: PluginHostServices;
	readonly ports: PluginPorts;
	/**
	 * Registers synchronous cleanup to run when this domain object is withdrawn.
	 * Async teardown belongs in the plugin's `stop()` hook.
	 */
	onDispose<R = void>(disposer: SyncDisposer<R>): () => void;
}

export type DomainObjectFactory<TDomain extends AnyDomainObject> = (
	ctx: DomainObjectContext<TDomain>,
) => ActiveDomainObjectImpl<TDomain>;

/** Scoped context given to an imperative contribution built via `sdk.extensions.implementWith`. */
export interface ContributionContext {
	readonly contributionKey: QualifiedId;
	readonly pointId: QualifiedId;
	readonly pluginId: string;
	readonly process: "main" | "renderer";
	readonly windowId?: string;
	readonly domainObjects: DomainObjectAccess;
	readonly extensions: PluginExtensions;
	readonly context: PluginContext;
	readonly logger: KernelLogger;
	readonly host: PluginHostServices;
	readonly ports: PluginPorts;
	/**
	 * Registers synchronous cleanup to run when this contribution is unbound.
	 * Async teardown belongs in the plugin's `stop()` hook.
	 */
	onDispose<R = void>(disposer: SyncDisposer<R>): () => void;
}

export interface PluginDomainObjects extends DomainObjectAccess {
	provide<TDomain extends AnyDomainObject>(
		domain: TDomain,
		factory: DomainObjectFactory<NoInfer<TDomain>>,
	): DomainObjectProvider<TDomain>;
}

export interface PluginContext {
	/** Sets one of this plugin's context keys, by local name. */
	set(key: string, value: boolean): void;
	get(key: string): boolean;
	evaluate(when: WhenExpression | undefined): boolean;
	subscribe(listener: () => void): () => void;
}

/** Per-plugin services injected by the host (storage, files, network…). */
export interface PluginHostServices {
	readonly [service: string]: unknown;
}

export interface PluginSdk {
	readonly pluginId: string;
	readonly process: "main" | "renderer";
	readonly windowId?: string;
	readonly manifest?: PluginManifest;
	readonly extensions: PluginExtensions;
	readonly domainObjects: PluginDomainObjects;
	readonly context: PluginContext;
	readonly logger: KernelLogger;
	/** Host-provided per-plugin services; see the host package for their types. */
	readonly host: PluginHostServices;
	/**
	 * Message ports between a plugin's renderer and main halves, for streams
	 * (terminal I/O). A renderer opens one of its own plugin's ports by name;
	 * main handles it.
	 */
	readonly ports: PluginPorts;
	/**
	 * Registers synchronous cleanup to run when the plugin unregisters.
	 * Async teardown belongs in the plugin's `stop()` hook.
	 */
	onDispose<R = void>(disposer: SyncDisposer<R>): () => void;
}

export interface PluginPorts {
	/** Main: handles the ports this plugin's renderers open under `name`. */
	handle(name: string, handler: PortHandler): () => void;
	/** Renderer: opens a port to this plugin's main handler for `name`; transferable (to a frame). */
	open(name: string, args?: unknown): MessagePort;
}

export interface SdkDependencies {
	readonly pluginId: string;
	readonly process: "main" | "renderer";
	readonly windowId?: string;
	readonly manifest?: PluginManifest;
	readonly scope: DisposableScope;
	readonly isActive: () => boolean;
	readonly extensions: ExtensionRegistry;
	readonly domainObjects: DomainObjectRegistry;
	readonly contextKeys: ContextKeyStore;
	readonly logger: KernelLogger;
	readonly host: PluginHostServices;
	readonly ports?: PortRegistry;
	readonly transport?: KernelTransport;
}

export function createDomainObjectAccess(
	domainObjects: DomainObjectRegistry,
	targetScope: DisposableScope,
	subscriber: DomainObjectSubscriber,
): DomainObjectAccess {
	const track = (dispose: () => void) => targetScope.add(dispose);
	return {
		get: (domain) => domainObjects.get(subscriber, domain, track),
		track: (domain, tracker) =>
			targetScope.add(domainObjects.track(subscriber, domain, tracker, track)),
		resolve: (reference) => domainObjects.resolve(reference),
	};
}

export function createPluginSdk(deps: SdkDependencies): PluginSdk {
	const { pluginId, scope, extensions, domainObjects, contextKeys } = deps;
	const rootSubscriber: DomainObjectSubscriber = {
		kind: "plugin",
		id: pluginId,
		pluginId,
	};
	const assertActive = () => {
		if (!deps.isActive()) {
			throw new KernelError("UNAVAILABLE", `Plugin "${pluginId}" is not active.`);
		}
	};

	const buildServices = (targetScope: DisposableScope, subscriber: DomainObjectSubscriber) => {
		const domainObjectsAccess = createDomainObjectAccess(domainObjects, targetScope, subscriber);
		const contextAccess: PluginContext = {
			set(key, value) {
				assertActive();
				const qualified = qualify(pluginId, key);
				const declaration = contextKeys.declarationFor(qualified);
				if (declaration && (declaration.scope === "global") !== (deps.process === "main")) {
					throw new KernelError(
						"VALIDATION",
						`Context key "${qualified}" is ${declaration.scope}-scoped and must be set in the ${declaration.scope === "global" ? "main" : "renderer"} process.`,
					);
				}
				contextKeys.set(pluginId, qualified, value);
			},
			get: (key) => contextKeys.get(key),
			evaluate: (when) => contextKeys.evaluate(when),
			subscribe: (listener) => targetScope.add(contextKeys.subscribe(() => listener())),
		};
		const portsAccess: PluginPorts = {
			handle(name, handler) {
				assertActive();
				if (deps.process !== "main" || !deps.ports) {
					throw new KernelError("UNAVAILABLE", "Ports are handled in the main process.");
				}
				return targetScope.add(deps.ports.handle(qualify(pluginId, name), handler));
			},
			open(name, args) {
				assertActive();
				if (deps.process !== "renderer" || !deps.transport?.openPort) {
					throw new KernelError("UNAVAILABLE", "Ports are opened from a window.");
				}
				const channel = new MessageChannel();
				deps.transport.openPort(qualify(pluginId, name), args ?? null, channel.port2);
				return channel.port1;
			},
		};
		const extensionsAccess: PluginExtensions = {
			implement(point, id, implementation) {
				assertActive();
				return targetScope.add(extensions.implement(pluginId, point, id, implementation));
			},
			implementWith(point, id, factory) {
				assertActive();
				const contributionKey = qualify(pluginId, id);
				const contributionScope = new DisposableScope();
				const contributionSubscriber: DomainObjectSubscriber = {
					kind: "contribution",
					id: contributionKey,
					pointId: point.id,
					pluginId,
				};
				const contributionServices = buildServices(contributionScope, contributionSubscriber);
				const ctx: ContributionContext = {
					contributionKey,
					pointId: point.id,
					pluginId,
					process: deps.process,
					...(deps.windowId === undefined ? {} : { windowId: deps.windowId }),
					domainObjects: contributionServices.domainObjects,
					extensions: contributionServices.extensions,
					context: contributionServices.context,
					logger: deps.logger,
					host: deps.host,
					ports: contributionServices.ports,
					onDispose: (disposer) => contributionScope.add(disposer as Disposer),
				};
				let implementation: ReturnType<typeof factory>;
				try {
					implementation = factory(ctx);
				} catch (error) {
					void contributionScope.dispose((disposeError) =>
						deps.logger.error(`Cleanup of "${contributionKey}" failed`, disposeError),
					);
					throw error;
				}
				let unimplement: () => void;
				try {
					unimplement = extensions.implement(pluginId, point, id, implementation);
				} catch (error) {
					void contributionScope.dispose((disposeError) =>
						deps.logger.error(`Cleanup of "${contributionKey}" failed`, disposeError),
					);
					throw error;
				}
				return targetScope.add(() => {
					unimplement();
					return contributionScope.dispose((disposeError) =>
						deps.logger.error(`Cleanup of "${contributionKey}" failed`, disposeError),
					);
				});
			},
			add(point, entry, implementation) {
				assertActive();
				const record = extensions.add(
					pluginId,
					point,
					entry as unknown as Readonly<Record<string, unknown>>,
					implementation,
				);
				const remove = targetScope.add(() => extensions.remove(point.id, record.key));
				return {
					key: record.key,
					update: (patch) => extensions.update(point.id, record.key, patch),
					remove,
				};
			},
			list: (point) => extensions.list(point),
			exclusive: (point) => extensions.exclusive(point),
			subscribe(point, listener) {
				return targetScope.add(
					extensions.subscribe((pointId) => {
						if (pointId === point.id) listener();
					}),
				);
			},
			async decide(point, input) {
				if (extensions.point(point.id).owner !== pluginId) {
					throw new KernelError(
						"PERMISSION_DENIED",
						`Only the owner of "${point.id}" can run its decisions.`,
					);
				}
				return extensions.decide(point, input);
			},
		};
		return {
			domainObjects: domainObjectsAccess,
			extensions: extensionsAccess,
			context: contextAccess,
			ports: portsAccess,
		};
	};

	const root = buildServices(scope, rootSubscriber);

	return {
		pluginId,
		process: deps.process,
		...(deps.windowId === undefined ? {} : { windowId: deps.windowId }),
		...(deps.manifest === undefined ? {} : { manifest: deps.manifest }),
		logger: deps.logger,
		host: deps.host,
		extensions: root.extensions,
		domainObjects: {
			...root.domainObjects,
			provide(domain, factory) {
				assertActive();
				const objectScope = new DisposableScope();
				const objectSubscriber: DomainObjectSubscriber = {
					kind: "domain-object",
					id: domain.id,
					pluginId,
				};
				const objectServices = buildServices(objectScope, objectSubscriber);
				type Provider = DomainObjectProvider<typeof domain>;
				let liveProvider: Provider | null = null;
				const requireProvider = (): Provider => {
					if (!liveProvider) {
						throw new KernelError(
							"UNAVAILABLE",
							`Domain object "${domain.id}" is not registered yet; access state/setState/update/emit inside methods or start().`,
						);
					}
					return liveProvider;
				};
				const ctx: DomainObjectContext<typeof domain> = {
					domainId: domain.id,
					pluginId,
					process: deps.process,
					...(deps.windowId === undefined ? {} : { windowId: deps.windowId }),
					get state() {
						return requireProvider().state;
					},
					setState: (next) => requireProvider().setState(next),
					update: (updater) => requireProvider().update(updater),
					emit: (event, payload) => requireProvider().emit(event, payload),
					domainObjects: objectServices.domainObjects,
					extensions: objectServices.extensions,
					context: objectServices.context,
					logger: deps.logger,
					host: deps.host,
					ports: objectServices.ports,
					onDispose: (disposer) => objectScope.add(disposer as Disposer),
				};
				let impl: ActiveDomainObjectImpl<typeof domain>;
				try {
					impl = factory(ctx);
				} catch (error) {
					void objectScope.dispose((disposeError) =>
						deps.logger.error(`Cleanup of "${domain.id}" failed`, disposeError),
					);
					throw error;
				}
				let provided: { provider: Provider; withdraw: () => void };
				try {
					provided = domainObjects.provide(
						pluginId,
						domain,
						{
							initialState: impl.initialState,
							methods: impl.methods,
						},
						(provider) => {
							liveProvider = provider;
						},
					);
				} catch (error) {
					liveProvider = null;
					void objectScope.dispose((disposeError) =>
						deps.logger.error(`Cleanup of "${domain.id}" failed`, disposeError),
					);
					throw error;
				}
				const disposeObject = scope.add(() => {
					provided.withdraw();
					return objectScope.dispose((disposeError) =>
						deps.logger.error(`Cleanup of "${domain.id}" failed`, disposeError),
					);
				});
				if (impl.start) {
					try {
						impl.start();
					} catch (error) {
						disposeObject();
						throw error;
					}
				}
				return provided.provider;
			},
		},
		context: root.context,
		ports: root.ports,
		onDispose: (disposer) => scope.add(disposer as Disposer),
	};
}
