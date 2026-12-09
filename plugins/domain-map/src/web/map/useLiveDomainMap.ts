import { useEffect, useRef, useState } from "react";

import { useKernel, useSdk } from "@kilo-desktop/kernel/web";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import { useStableCallback } from "@kilo-desktop/ui/hooks/use-stable";

import type { Activity } from "./activity";
import { ActivityLog, type ActivityEntry } from "./activity-log";
import { DomainMapScene } from "./DomainMapScene";
import { deliveryOf, type DomainMap } from "./model";
import { effectiveMapPreferences, useMapPreferences } from "./preferences";
import { useDomainMap } from "./useDomainMap";

/** How often the live log re-renders while activity streams in. */
const LOG_REFRESH_MS = 150;

const LABEL_CLASS =
	"px-1 text-[10px] font-medium text-white/85 [text-shadow:0_1px_2px_rgb(0_0_0/0.9)]";
const PLANE_LABEL_CLASS = "text-[11px] font-semibold tracking-widest text-white/45 uppercase";
const TOOLTIP_CLASS =
	"rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md";

interface SceneView {
	readonly scene: DomainMapScene | null;
	/** Why the 3D view couldn't start (no WebGL 2), if it couldn't. */
	readonly failure: string | null;
}

/** A scene for as long as its canvas is mounted, created from the canvas's ref callback. */
function useScene(onSelect: (domainId: string | null) => void) {
	const [view, setView] = useState<SceneView>({ scene: null, failure: null });
	const onSelectRef = useLatestRef(onSelect);
	const canvasRef = useStableCallback((canvas: HTMLCanvasElement | null) => {
		if (!canvas) return;
		let created: DomainMapScene;
		try {
			created = new DomainMapScene(canvas, {
				onSelect: (id) => onSelectRef.current(id),
				labelClassName: LABEL_CLASS,
				planeLabelClassName: PLANE_LABEL_CLASS,
				tooltipClassName: TOOLTIP_CLASS,
			});
		} catch (error) {
			setView({ scene: null, failure: error instanceof Error ? error.message : String(error) });
			return;
		}
		setView({ scene: created, failure: null });
		return () => {
			created.dispose();
			setView({ scene: null, failure: null });
		};
	});
	return { canvasRef, ...view };
}

/**
 * Subscribes to each domain object in `ids` that this window can reach: its
 * state changes and each of its events. Returns the unsubscribe.
 */
function followDomainObjects(
	kernel: ReturnType<typeof useKernel>,
	sdk: ReturnType<typeof useSdk>,
	ids: readonly string[],
	onActivity: (activity: Activity) => void,
): () => void {
	const stops: (() => void)[] = [];
	for (const id of ids) {
		const record = kernel.discovery.domainObjects.get(id as never);
		if (!record) continue;
		const handle = sdk.domainObjects.get(record.definition);
		if (!handle) continue;
		stops.push(handle.subscribe(() => onActivity({ kind: "state", domainId: id })));
		for (const event of Object.keys(record.definition.events)) {
			stops.push(
				handle.on(event as never, (payload: unknown) =>
					onActivity({ kind: "event", domainId: id, event, payload }),
				),
			);
		}
	}
	return () => {
		for (const stop of stops) stop();
	};
}

/**
 * Follows every domain object provided in this window (main's through their
 * mirrors): its state changes and each of its events, as a plain listener of
 * this plugin. The kernel doesn't tell plugins who else listens, so this is
 * what the domain objects do, not who receives it.
 */
function useDomainActivity(map: DomainMap, onActivity: (activity: Activity) => void) {
	const kernel = useKernel();
	const sdk = useSdk();
	const latest = useLatestRef(onActivity);
	// A string, so the subscriptions only change when the set of provided objects does.
	const watched = map.domains
		.filter((domain) => domain.provided)
		.map((domain) => domain.id)
		.join("\n");
	useEffect(
		() =>
			followDomainObjects(kernel, sdk, watched ? watched.split("\n") : [], (activity) =>
				latest.current(activity),
			),
		[kernel, sdk, watched, latest],
	);
}

export interface LiveDomainMap {
	readonly canvasRef: (canvas: HTMLCanvasElement | null) => void;
	readonly scene: DomainMapScene | null;
	/** Why the 3D view couldn't start (no WebGL 2), if it couldn't. */
	readonly failure: string | null;
	readonly map: DomainMap;
	/** Latest activity, newest first. */
	readonly entries: readonly ActivityEntry[];
}

/**
 * The Domain Map kept live: the map from what plugins declare, a scene
 * drawing it on the attached canvas, and every state change and event of the
 * domain objects this window can see, animated and logged as this window's
 * preferences allow.
 */
export function useLiveDomainMap({
	selected,
	onSelect,
}: {
	readonly selected: string | null;
	readonly onSelect: (domainId: string | null) => void;
}): LiveDomainMap {
	const preferences = useMapPreferences();
	const effective = effectiveMapPreferences(preferences);
	const map = useDomainMap({
		includeDomains: effective.showDomains,
		includeAllPlugins: effective.showPlugins && !effective.showDomains && !effective.showPoints,
		includeUnprovided: effective.includeUnprovided,
		includePoints: effective.showPoints,
	});
	const { canvasRef, scene, failure } = useScene(onSelect);
	const [log] = useState(() => new ActivityLog());
	const [entries, setEntries] = useState<readonly ActivityEntry[]>([]);

	useEffect(() => scene?.show(map), [scene, map]);
	useEffect(() => scene?.select(selected), [scene, selected]);
	useEffect(() => {
		if (scene) scene.setPaused(!effective.live);
	}, [scene, effective.live]);
	useEffect(() => {
		if (scene) scene.setAutoRotate(effective.rotate);
	}, [scene, effective.rotate]);
	useEffect(() => {
		if (scene) scene.setShowPlugins(effective.showPlugins);
	}, [scene, effective.showPlugins]);
	useEffect(() => {
		if (scene) scene.setShowUses(effective.showUses);
	}, [scene, effective.showUses]);
	useEffect(() => {
		if (scene) scene.setShowCopies(effective.showCopies);
	}, [scene, effective.showCopies]);
	useEffect(() => {
		if (scene) scene.setShowFeeds(effective.showFeeds);
	}, [scene, effective.showFeeds]);
	useEffect(() => {
		if (scene) scene.setOnlyActive(effective.onlyActive);
	}, [scene, effective.onlyActive]);

	const latest = useLatestRef({ map, scene, effective });
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	useDomainActivity(map, (activity) => {
		const current = latest.current;
		if (!current.effective.live) return;
		if (activity.kind === "state" && !current.effective.showState) return;
		let recipients: number;
		if (current.scene) {
			recipients = current.scene.deliver(activity);
		} else {
			const delivery = deliveryOf(current.map, activity.domainId, activity);
			recipients = delivery.direct.length + delivery.relayed.length;
		}
		log.add(activity, recipients);
		if (timer.current !== undefined) return;
		timer.current = setTimeout(() => {
			timer.current = undefined;
			setEntries(log.entries());
		}, LOG_REFRESH_MS);
	});

	return { canvasRef, scene, failure, map, entries };
}
