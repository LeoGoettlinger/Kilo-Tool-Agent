import { lstat } from "node:fs/promises";
import path from "node:path";

import { KernelError, KernelOs, type PluginSdk } from "@kilo-desktop/kernel";

import type { Workspace } from "../../contracts/model";
import { authorizePath } from "./authorize";

/**
 * Hands a path inside a workspace folder to the host's file manager reveal
 * (Electron's `shell.showItemInFolder`, which picks Finder, File Explorer or
 * the freedesktop file manager). Containment is judged on the resolved path,
 * and the resolved path is revealed, unless the entry's own folder is inside
 * a workspace folder too: then the entry is revealed in that folder, so a
 * symlink there shows as itself. Either way the file manager only ever opens
 * a folder inside a workspace (or a workspace folder's parent, for a
 * workspace folder itself).
 */
export async function revealInFileManager(
	sdk: PluginSdk,
	workspaces: readonly Workspace[],
	target: string,
): Promise<{ revealed: true }> {
	const { allowed, path: resolved } = await authorizePath(workspaces, target, "inside");
	if (!allowed || !resolved) {
		throw new KernelError("VALIDATION", "That file isn't in a workspace folder.");
	}
	const lexical = path.resolve(target);
	try {
		await lstat(lexical);
		await lstat(resolved);
	} catch {
		throw new KernelError("NOT_FOUND", "File not found.");
	}
	const parent = await authorizePath(workspaces, path.dirname(lexical), "inside");
	const revealed =
		parent.allowed && parent.path ? path.join(parent.path, path.basename(lexical)) : resolved;
	const os = sdk.domainObjects.get(KernelOs);
	if (!os) throw new KernelError("UNAVAILABLE", "Revealing files is unavailable.");
	await os.methods.showItemInFolder({ path: revealed });
	return { revealed: true };
}
