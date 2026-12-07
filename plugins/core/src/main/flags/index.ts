import { KernelFlagSource, type PluginSdk } from "@kilo-desktop/kernel";

import { LaunchDarklyFlagSource } from "./flag-source";
import type { FeatureFlagProvider } from "./types";

export type { FeatureFlagProvider } from "./types";

export interface FlagsOptions {
	/** Creates the flag backend: LaunchDarkly, or defaults only when it isn't configured. */
	readonly createProvider: () => FeatureFlagProvider;
}

/**
 * The flags area: LaunchDarkly as the kernel's flag source (`launchdarkly`).
 * The kernel owns flag declarations, values, overrides and `kernel/flag:*`
 * context keys; it identifies the active source once plugins finish
 * activating and disposes it when unbound or on quit.
 */
export function activateFlags(sdk: PluginSdk, options: FlagsOptions): void {
	const source = new LaunchDarklyFlagSource({
		provider: options.createProvider(),
		logger: sdk.logger,
	});
	sdk.extensions.implement(KernelFlagSource, "launchdarkly", source);
}
