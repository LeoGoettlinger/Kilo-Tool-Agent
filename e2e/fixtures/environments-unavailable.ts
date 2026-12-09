import path from "node:path";

import { test as environmentsTest } from "./environments.js";

/**
 * The environments worker app without a conda bridge payload. `BRIDGE_PAYLOAD`
 * is the plugin's documented override, so the provider reports "unavailable"
 * instead of using the packaged bridge.
 */
export const test = environmentsTest.extend({
	appIsolationKey: "environments-unavailable",
	appLaunchEnv: [
		async ({ condaSandbox }, use) => {
			await use({ BRIDGE_PAYLOAD: path.join(condaSandbox.envsDir, "missing-bridge") });
		},
		{ scope: "worker" },
	],
});
