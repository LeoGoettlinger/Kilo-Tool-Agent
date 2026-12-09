import { useEffect, useState } from "react";

import {
	KernelDomainObjects,
	type DomainObjectSubscription,
	type QualifiedId,
} from "@kilo-desktop/kernel";
import { useKernel, useSdk } from "@kilo-desktop/kernel/web";

import {
	buildDomainMap,
	type DomainMap,
	type DomainMapInput,
	type SubscriptionSummary,
} from "./model";

/** Domain objects and subscriptions come and go in bursts; redraw at most this often. */
const REFRESH_MS = 250;

type Kernel = ReturnType<typeof useKernel>;
type Sdk = ReturnType<typeof useSdk>;

type KernelInput = Omit<
	DomainMapInput,
	"includeDomains" | "includeAllPlugins" | "includeUnprovided" | "includePoints"
>;

/**
 * The map's input, from what the kernel discovered plus live main-process and
 * window-process domain object subscriptions.
 */
function readKernelInput(kernel: Kernel, sdk: Sdk): KernelInput {
	const { discovery } = kernel;
	const plugins = discovery.plugins
		.filter((plugin) => plugin.status === "resolved")
		.map(({ manifest }) => ({
			id: manifest.id,
			name: manifest.displayName ?? manifest.id,
			main: Boolean(manifest.main),
			web: Boolean(manifest.web),
			requires: Object.keys(manifest.requires ?? {}),
		}));
	const domains = [...discovery.domainObjects.values()].map(({ owner, definition }) => ({
		id: definition.id,
		owner,
		home: definition.home,
		events: Object.keys(definition.events),
		...(definition.description ? { description: definition.description } : {}),
	}));
	const points = [...discovery.extensionPoints.values()].map(({ owner, definition }) => ({
		id: definition.id,
		owner,
		process: definition.implementation?.process ?? "data",
	}));
	const contributions = discovery.contributions.map(({ pointId, pluginId }) => ({
		pointId,
		pluginId,
	}));
	const mainSubscriptions =
		(sdk.domainObjects.get(KernelDomainObjects)?.getState().subscriptions as
			| readonly DomainObjectSubscription[]
			| undefined) ?? [];
	const subscriptions: SubscriptionSummary[] = [
		...mainSubscriptions.map((sub) => ({ process: "main" as const, ...sub })),
		...kernel.domainObjects.subscriptions().map((sub) => ({ process: "window" as const, ...sub })),
	];
	return {
		plugins,
		domains,
		points,
		contributions,
		subscriptions,
		selfPluginId: sdk.pluginId,
		isProvided: (id: string) => kernel.domainObjects.isProvided(id as QualifiedId),
	};
}

/**
 * Calls `onChange` (at most every REFRESH_MS) when domain objects, live
 * subscriptions (main or window), or plugin states change.
 */
function followKernelChanges(kernel: Kernel, sdk: Sdk, onChange: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const schedule = () => {
		if (timer !== undefined) return;
		timer = setTimeout(() => {
			timer = undefined;
			onChange();
		}, REFRESH_MS);
	};
	let stopMainSubs = () => {};
	const stopTrackMain = sdk.domainObjects.track(KernelDomainObjects, {
		added: (handle) => {
			stopMainSubs = handle.subscribe(schedule);
			schedule();
		},
		removed: () => {
			stopMainSubs();
			stopMainSubs = () => {};
		},
	});
	const stopDomains = kernel.domainObjects.onChange(schedule);
	const stopWindowSubs = kernel.domainObjects.onSubscriptionsChange(schedule);
	const stopPlugins = kernel.onPluginStateChange(schedule);
	// Catch up on anything that changed between the caller's first read and subscribing.
	schedule();
	return () => {
		clearTimeout(timer);
		stopMainSubs();
		stopTrackMain();
		stopDomains();
		stopWindowSubs();
		stopPlugins();
	};
}

/** The map's input, read again whenever what the kernel discovered or live subscriptions change. */
export function useDomainMapInput(): KernelInput {
	const kernel = useKernel();
	const sdk = useSdk();
	const [input, setInput] = useState(() => readKernelInput(kernel, sdk));
	useEffect(
		() => followKernelChanges(kernel, sdk, () => setInput(readKernelInput(kernel, sdk))),
		[kernel, sdk],
	);
	return input;
}

/** The live map, as this window's preferences ask for it. */
export function useDomainMap({
	includeDomains = true,
	includeAllPlugins = false,
	includeUnprovided,
	includePoints,
}: {
	readonly includeDomains?: boolean;
	readonly includeAllPlugins?: boolean;
	readonly includeUnprovided: boolean;
	readonly includePoints: boolean;
}): DomainMap {
	const input = useDomainMapInput();
	return buildDomainMap({
		...input,
		includeDomains,
		includeAllPlugins,
		includeUnprovided,
		includePoints,
	});
}
