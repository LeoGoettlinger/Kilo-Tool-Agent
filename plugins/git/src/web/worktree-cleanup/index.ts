import type { PluginSdk } from "@kilo-desktop/kernel";
import { CleanupSection } from "@kilo-desktop/plugin-work-sessions/contracts";

import { WorktreeCleanupSettings } from "./WorktreeCleanupSettings";

/** Settings → Cleanup → Worktrees. */
export function activateWorktreeCleanupSettings(sdk: PluginSdk): void {
	sdk.extensions.implement(CleanupSection, "worktrees", WorktreeCleanupSettings);
}
