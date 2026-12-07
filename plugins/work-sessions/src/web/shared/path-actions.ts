import { KernelClipboard, type PluginSdk } from "@kilo-desktop/kernel";

import { Workspaces } from "../../contracts";
import { foldersOfWorkSession, relativePanePath } from "./pane-path";
import { reportFailure } from "./report-failure";

/**
 * Copying a path and revealing it in the file manager, shared by the tab
 * commands (which act on a pane's file) and the resource actions (which act
 * on any file or folder a surface shows).
 */

/** Copies `path`, relative to the work session's folders when `relative`; failures are reported. */
export function copyPath(
	sdk: PluginSdk,
	{
		path,
		workSessionId,
		relative,
	}: { readonly path: string; readonly workSessionId: string; readonly relative: boolean },
): Promise<void> {
	const text = relative ? relativePanePath(path, foldersOfWorkSession(sdk, workSessionId)) : path;
	const clipboard = sdk.domainObjects.get(KernelClipboard);
	// Inside `then`, so a missing navigator.clipboard (a sync throw) is reported too.
	return Promise.resolve()
		.then(() =>
			clipboard
				? clipboard.methods.writeText({ text })
				: globalThis.navigator.clipboard.writeText(text),
		)
		.catch(reportFailure("Could not copy the path", "The clipboard isn't available."));
}

/** Reveals `path` (inside a workspace folder) in the OS file manager; failures are reported. */
export function revealPath(sdk: PluginSdk, path: string): Promise<void> {
	const workspaces = sdk.domainObjects.get(Workspaces);
	return Promise.resolve()
		.then(async () => {
			if (!workspaces) throw new Error("Workspaces are unavailable.");
			await workspaces.methods.revealInFileManager({ path });
		})
		.catch(reportFailure("Could not reveal the file", "The file manager isn't available."));
}
