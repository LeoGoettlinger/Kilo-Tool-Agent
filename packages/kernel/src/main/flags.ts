import {
	flagKey,
	KernelFlag,
	KernelFlags,
	KernelFlagSource,
	KernelIdentity,
	type FlagRecord,
	type FlagSource,
	type FlagValue,
} from "../builtins";
import type { DomainObjectProvider } from "../domain-object-registry";
import type { MetadataOf } from "../extension-point";
import { isLocalName } from "../ids";
import type { Kernel } from "../kernel";

interface Declaration {
	readonly pluginId: string;
	readonly metadata: MetadataOf<typeof KernelFlag>;
}

/**
 * Provides `kernel/flags` and the `kernel/flag:<id>` context keys.
 *
 * Declarations come from manifests (discovery), not the live registry, so a
 * plugin gated on its own flag declares it while inactive and can be started
 * by it. A flag's value is, in order: the host's override, the flag source's
 * value, its declared default. Values the source reports for undeclared
 * flags are ignored. The `flag-source` winner is followed like any exclusive
 * contribution: the kernel subscribes while it is bound, calls `identify`
 * with `kernel/identity` once initial plugin activation finishes (`start`),
 * then again whenever the identity or winning source changes, and disposes
 * unbound sources as well as any remaining bound sources at quit (`dispose`).
 * Without a source, flags are `ready` at once with their defaults; with one,
 * `ready` waits for its first values.
 */
export function provideFlags(
	core: Kernel,
	overrides: Readonly<Record<string, FlagValue>> = {},
): { start(): void; dispose(): Promise<void> } {
	const sdk = core.kernelSdk;
	const declarations = collectDeclarations(core);

	let source: FlagSource | undefined;
	let stopSource: (() => void) | undefined;
	const boundSources = new Set<FlagSource>();
	let started = false;
	let disposed = false;

	const snapshot = () => {
		const values = source ? safely(() => source!.values(), null) : {};
		const flags: Record<string, FlagRecord> = {};
		for (const [id, { pluginId, metadata }] of declarations) {
			const [value, origin] =
				id in overrides
					? [overrides[id]!, "override" as const]
					: values && id in values
						? [values[id]!, "source" as const]
						: [metadata.default, "default" as const];
			flags[id] = {
				value,
				default: metadata.default,
				description: metadata.description,
				pluginId,
				origin,
			};
		}
		return { ready: values !== null, flags };
	};

	const safely = <T>(read: () => T, fallback: T): T => {
		try {
			return read();
		} catch (error) {
			sdk.logger.error("The flag source failed", error);
			return fallback;
		}
	};

	let identify = () => {};
	const provider: DomainObjectProvider<typeof KernelFlags> = sdk.domainObjects.provide(
		KernelFlags,
		(ctx) => {
			identify = () => {
				if (!started || !source) return;
				const identity = ctx.domainObjects.get(KernelIdentity)?.getState();
				if (!identity) return;
				const failed = (error: unknown) =>
					ctx.logger.error("The flag source failed to identify", error);
				try {
					void Promise.resolve(source.identify(identity)).catch(failed);
				} catch (error) {
					failed(error);
				}
			};
			return {
				initialState: snapshot(),
				methods: {},
				start() {
					ctx.domainObjects.get(KernelIdentity)?.on("changed", identify);
				},
			};
		},
	);

	const publish = () => {
		const previous = provider.state;
		const next = snapshot();
		const changed = [...declarations.keys()].filter(
			(id) => previous.flags[id]?.value !== next.flags[id]?.value,
		);
		if (changed.length === 0 && previous.ready === next.ready) return;
		provider.setState(next);
		for (const id of changed) sdk.context.set(`flag:${id}`, next.flags[id]!.value === true);
		if (changed.length > 0) provider.emit("changed", { ids: changed });
	};
	for (const [id, flag] of Object.entries(provider.state.flags)) {
		sdk.context.set(`flag:${id}`, flag.value === true);
	}

	const disposeSource = async (target: FlagSource | undefined): Promise<void> => {
		try {
			await target?.dispose?.();
		} catch (error) {
			sdk.logger.error("The flag source failed to dispose", error);
		}
	};

	const follow = () => {
		if (disposed) return;
		const currentBound = new Set<FlagSource>();
		for (const contribution of core.extensions.all(KernelFlagSource)) {
			if (contribution.implementation) currentBound.add(contribution.implementation);
		}
		for (const candidate of currentBound) boundSources.add(candidate);
		for (const candidate of [...boundSources]) {
			if (currentBound.has(candidate)) continue;
			boundSources.delete(candidate);
			void disposeSource(candidate);
		}
		const winner = core.extensions.exclusive(KernelFlagSource).winner?.implementation;
		if (winner === source) return;
		stopSource?.();
		stopSource = undefined;
		source = winner;
		if (source) {
			stopSource = safely(() => source!.subscribe(publish), undefined);
			identify();
		}
		publish();
	};

	core.extensions.subscribe((extensionPointId) => {
		if (extensionPointId === KernelFlagSource.id) follow();
	});

	return {
		start() {
			if (started || disposed) return;
			started = true;
			identify();
		},
		async dispose() {
			if (disposed) return;
			disposed = true;
			const remaining = [...boundSources];
			boundSources.clear();
			stopSource?.();
			stopSource = undefined;
			source = undefined;
			await Promise.all(remaining.map(disposeSource));
		},
	};
}

/** Flag declarations from every manifest, by flag id; the first plugin to declare an id keeps it. */
function collectDeclarations(core: Kernel): Map<string, Declaration> {
	const declarations = new Map<string, Declaration>();
	for (const contribution of core.discovery.contributions) {
		if (contribution.pointId !== KernelFlag.id) continue;
		const { id } = contribution.entry;
		const existing = declarations.get(id);
		if (existing) {
			core.kernelSdk.logger.warn(
				`Flag "${id}" from "${contribution.pluginId}" is ignored: "${existing.pluginId}" declares it.`,
			);
		} else if (!isLocalName(flagKey(id).slice("kernel/".length))) {
			core.kernelSdk.logger.warn(`Flag "${id}" from "${contribution.pluginId}" has an invalid id.`);
		} else {
			declarations.set(id, {
				pluginId: contribution.pluginId,
				metadata: contribution.entry.metadata as Declaration["metadata"],
			});
		}
	}
	return declarations;
}
