import {
	createHashHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	type AnyRouter,
	type RouterHistory,
} from "@tanstack/react-router";

import { Frame } from "./Frame";
import { MainView } from "./MainView";
import { stringSearch } from "./navigation";
import { SettingsLanding, SettingsLayout, SettingsSectionRoute } from "../settings";

/** The home view stays mounted under the routes drawn over it, so opening Settings keeps its state. */
function AppLayout() {
	return (
		<>
			<MainView />
			<Outlet />
		</>
	);
}

/**
 * The main window's routes: the contributed home view at "/" and the
 * settings modal at "/settings/<section>", drawn over the home view.
 * Plugins add views through the shell's extension points, never routes of
 * their own.
 */
export function createShellRouter(history: RouterHistory = createHashHistory()): AnyRouter {
	const root = createRootRoute({
		component: () => (
			<Frame>
				<Outlet />
			</Frame>
		),
		notFoundComponent: MainView,
	});
	const app = createRoute({ getParentRoute: () => root, id: "app", component: AppLayout });
	const home = createRoute({ getParentRoute: () => app, path: "/", component: () => null });
	const settings = createRoute({
		getParentRoute: () => app,
		path: "/settings",
		component: SettingsLayout,
	});
	const settingsIndex = createRoute({
		getParentRoute: () => settings,
		path: "/",
		component: SettingsLanding,
	});
	const section = createRoute({
		getParentRoute: () => settings,
		path: "$section",
		component: SettingsSectionRoute,
		validateSearch: stringSearch,
	});
	return createRouter({
		routeTree: root.addChildren([
			app.addChildren([home, settings.addChildren([settingsIndex, section])]),
		]),
		history,
	}) as unknown as AnyRouter;
}
