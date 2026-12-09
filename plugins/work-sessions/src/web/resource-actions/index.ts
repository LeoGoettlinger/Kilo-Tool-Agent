import type { PluginSdk } from "@kilo-desktop/kernel";
import { revealInFileManagerLabel } from "@kilo-desktop/ui/lib/reveal-in-file-manager";

import {
	FileObjectType,
	resolvePathInFolders,
	ResourceAction,
	singleResource,
	Workspaces,
	type ResourceActionTarget,
	type WorkSessionFolder,
} from "../../contracts";
import { copyPath, revealPath } from "../shared/path-actions";

function targetPath(target: ResourceActionTarget): string | undefined {
	const resource = singleResource(target);
	return resource?.ref.type === FileObjectType.id && resource.ref.id ? resource.ref.id : undefined;
}

/** Every registered workspace's folders: what `Workspaces.revealInFileManager` authorizes ("inside"). */
function workspaceFolders(sdk: PluginSdk): WorkSessionFolder[] {
	return (sdk.domainObjects.get(Workspaces)?.getState().workspaces ?? []).flatMap((workspace) =>
		workspace.folders.map(({ path, isPrimary }) => ({ path, isPrimary })),
	);
}

/**
 * kilo.work-sessions' own resource actions, shown wherever a file or folder
 * is (a tab's menu, the Files explorer): copy its path, absolute or relative
 * to the work session's folders, and reveal it in the file manager — only
 * inside a workspace folder (managed worktrees included, as they live
 * inside their workspace's primary folder), the paths the workspaces'
 * reveal takes. A work session without a workspace offers no reveal.
 */
export function activateResourceActions(sdk: PluginSdk): void {
	const copy = (relative: boolean) => ({
		appliesTo: (target: ResourceActionTarget) => targetPath(target) !== undefined,
		run: async (target: ResourceActionTarget) => {
			const path = targetPath(target);
			if (path) await copyPath(sdk, { path, workSessionId: target.workSessionId, relative });
		},
	});
	sdk.extensions.implement(ResourceAction, "copy-path", copy(false));
	sdk.extensions.implement(ResourceAction, "copy-relative-path", copy(true));
	sdk.extensions.implement(ResourceAction, "reveal-in-file-manager", {
		title: () => revealInFileManagerLabel(),
		appliesTo: (target) => {
			const path = targetPath(target);
			return path !== undefined && resolvePathInFolders(workspaceFolders(sdk), path) !== null;
		},
		run: async (target) => {
			const path = targetPath(target);
			if (path) await revealPath(sdk, path);
		},
	});
}
