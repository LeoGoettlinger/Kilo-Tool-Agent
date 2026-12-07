import {
	KernelError,
	KernelWindows,
	type DomainObjectCaller,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import { Panes } from "@kilo-desktop/plugin-work-sessions/contracts";

import { FILES_PLUGIN_ID, OpenFiles, type OpenFile } from "../contracts";

/**
 * The documents Files panes show across windows. Each window's kilo.files
 * keeps its own panes' documents (`OpenDocuments` in the renderer) and
 * reports what each shows here, so a window's explorer can warn about, or
 * wait for, unsaved edits and saves in a pane popped out into another
 * window (or shown in the main window while the explorer is popped out).
 *
 * Invariants:
 * - one entry per work session and pane, recording the window that last
 *   reported it: a pane is shown in one window at a time, and a pane moving
 *   between windows (popped out, docked) reports from its new one;
 * - only kilo.files' own windows report, and the window is the caller's
 *   (the transport vouches for it), never an argument;
 * - a window forgetting a pane drops it only while that window still holds
 *   it, so a late unmount in the window a pane left can't drop the entry
 *   the pane's new window reported;
 * - entries go with their window (closed, or reset when it loads again,
 *   since a reloaded window has no documents) and with their pane (closed).
 *
 * Renames are announced through it (`moved`) rather than by `documents`
 * because they belong to a work session's panes; the event is emitted
 * before `announceMove` returns, so every window hears it before the panes
 * the renaming window updates next.
 */
export function provideOpenFiles(sdk: PluginSdk): void {
	sdk.domainObjects.provide(OpenFiles, (ctx) => {
		const keyOf = (entry: { workSessionId: string; paneId: string }) =>
			`${entry.workSessionId}\u0000${entry.paneId}`;
		const keep = (predicate: (entry: OpenFile) => boolean) => {
			const documents = ctx.state.documents.filter(predicate);
			if (documents.length !== ctx.state.documents.length) ctx.setState({ documents });
		};

		const pruneClosedPanes = () => {
			const byWorkSession = ctx.domainObjects.get(Panes)?.getState().byWorkSession;
			if (!byWorkSession) return;
			const open = new Set(
				Object.entries(byWorkSession).flatMap(([workSessionId, session]) =>
					session.panes.map((pane) => keyOf({ workSessionId, paneId: pane.id })),
				),
			);
			keep((entry) => open.has(keyOf(entry)));
		};

		return {
			initialState: { documents: [] },
			methods: {
				report: (input, caller) => {
					const windowId = reportingWindow(caller);
					const key = keyOf(input);
					ctx.setState({
						documents: [
							...ctx.state.documents.filter((entry) => keyOf(entry) !== key),
							{ ...input, windowId },
						],
					});
				},
				forget: (input, caller) => {
					const windowId = reportingWindow(caller);
					const key = keyOf(input);
					keep((entry) => keyOf(entry) !== key || entry.windowId !== windowId);
				},
				reset: (_input, caller) => {
					const windowId = reportingWindow(caller);
					keep((entry) => entry.windowId !== windowId);
				},
				announceMove: (input, caller) => {
					reportingWindow(caller);
					ctx.emit("moved", input);
				},
			},
			start() {
				const stops: (() => void)[] = [];
				ctx.onDispose(() => {
					for (const stop of stops.splice(0)) stop();
				});
				stops.push(
					ctx.domainObjects.track(KernelWindows, {
						added: (windows) =>
							void stops.push(
								windows.on("closed", ({ windowId }) =>
									keep((entry) => entry.windowId !== windowId),
								),
							),
						removed: () => undefined,
					}),
					ctx.domainObjects.track(Panes, {
						added: (panes) => {
							stops.push(panes.subscribe(pruneClosedPanes));
							pruneClosedPanes();
						},
						removed: () => undefined,
					}),
				);
			},
		};
	});
}

function reportingWindow(caller: DomainObjectCaller): string {
	if (caller.pluginId !== FILES_PLUGIN_ID || caller.process !== "renderer" || !caller.windowId) {
		throw new KernelError("PERMISSION_DENIED", "Only kilo.files' windows report their documents.");
	}
	return caller.windowId;
}
