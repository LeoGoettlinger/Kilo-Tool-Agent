import { createElement } from "react";

import {
	KernelCommand,
	KernelRoot,
	KernelWindows,
	type DomainObjectContext,
	type PluginSdk,
} from "@kilo-desktop/kernel";

import { ShellWindow } from "../../contracts";
import { startAppMenu } from "./app-menu";
import { connectWindowNavigation, routeDeepLinks, routerGo } from "./navigation";
import { createShellRouter } from "./router";
import { ShellRoot } from "./ShellRoot";
import { startThemeRuntime } from "./theme-runtime";
import { createShellUiState, type ShellUiState } from "./ui-state";

/**
 * The frame area. Every window gets the theme runtime (`kilo.shell/theme`) and
 * `kilo.shell/window` (its native app menu, and in the main window its router,
 * navigation bridge, deep links, and frame); secondary windows close with
 * `close-window`.
 */
export function activateFrame(sdk: PluginSdk): DomainObjectContext<typeof ShellWindow> {
	startThemeRuntime(sdk);

	let windowCtx!: DomainObjectContext<typeof ShellWindow>;
	const secondary = Boolean(sdk.context.get("kernel/secondaryWindow"));
	const router = secondary ? undefined : createShellRouter();
	const ui = secondary ? undefined : createShellUiState();
	const go = router ? routerGo(router) : undefined;

	sdk.domainObjects.provide(ShellWindow, (ctx) => {
		windowCtx = ctx;
		return {
			initialState: {},
			methods: {},
			start() {
				startAppMenu(ctx);
				if (router && ui && go) {
					connectWindowNavigation(ctx, router, ui);
					routeDeepLinks(ctx, go);
				}
			},
		};
	});

	// Bound only in secondary windows (its `when`); there ⌘W closes the window itself.
	sdk.extensions.implement(KernelCommand, "close-window", () => {
		if (!sdk.windowId) return;
		return sdk.domainObjects.get(KernelWindows)?.methods.close({ windowId: sdk.windowId });
	});

	if (!router || !ui || !go) return windowCtx;

	publishTakeoverShown(sdk, ui);
	sdk.extensions.implement(KernelRoot, "frame", function ShellFrame() {
		return createElement(ShellRoot, { router, ui });
	});

	sdk.extensions.implement(KernelCommand, "open-settings", () => go("/settings"));
	sdk.extensions.implement(KernelCommand, "go-home", () => go("/"));
	sdk.extensions.implement(KernelCommand, "toggle-sidebar", () => ui.toggleSidebar());
	sdk.extensions.implement(KernelCommand, "command-palette", () =>
		ui.setPaletteOpen(!ui.isPaletteOpen()),
	);
	sdk.extensions.implement(KernelCommand, "show-shortcuts", () =>
		ui.setShortcutsOpen(!ui.isShortcutsOpen()),
	);
	return windowCtx;
}

/** Keeps `kilo.shell/takeoverShown` true while a take-over covers this window. */
function publishTakeoverShown(sdk: PluginSdk, ui: ShellUiState): void {
	let shown = false;
	const publish = () => {
		const next = ui.takeover() !== null;
		if (next === shown) return;
		shown = next;
		sdk.context.set("takeoverShown", next);
	};
	sdk.onDispose(ui.subscribe(publish));
}
