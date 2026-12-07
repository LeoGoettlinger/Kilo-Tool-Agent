import { resolvePathInFolders } from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	absoluteFilePath,
	basename,
	FILE_OBJECT_TYPE,
	filePanePath,
	FILES_PANE_KIND,
	type FilePaneFacts,
} from "../../contracts/panes.js";

/**
 * Which panes and documents a renamed or trashed explorer entry touches.
 * Entries are absolute with their folder's separator, as `absoluteFilePath`
 * builds them; the paths matched against them are compared as
 * `resolvePathInFolders` compares them when panes open (either separator,
 * letter case folded where the filesystem ignores it), so whatever opened a
 * file finds it here. Any pane showing a file object counts; a Files pane is
 * also read as its kind reads it (`filePanePath`), so one naming its file
 * only in origin's metadata is found too. Other kinds' metadata means
 * nothing here.
 */

interface PaneFacts extends FilePaneFacts {
	readonly id: string;
	readonly kind?: string;
}

function filePath(pane: PaneFacts): string | undefined {
	if (pane.object?.type === FILE_OBJECT_TYPE) return pane.object.id;
	return pane.kind === FILES_PANE_KIND ? filePanePath(pane) : undefined;
}

const isAbsolutePath = (path: string) => /^(?:[\\/]|[A-Za-z]:[\\/])/u.test(path);

/** The `/`-separated path of `path` inside `entry` ("" for the entry itself); null outside it. */
function pathInside(path: string, entry: string): string | null {
	if (!isAbsolutePath(path)) return null;
	return resolvePathInFolders([{ path: entry, isPrimary: true }], path)?.relativePath ?? null;
}

export function isAtOrUnder(path: string, entry: string): boolean {
	return pathInside(path, entry) !== null;
}

/** Where `path` is once `from` moved to `to`; null when the move doesn't touch it. */
export function movedPath(path: string, from: string, to: string): string | null {
	const inside = pathInside(path, from);
	if (inside === null) return null;
	return inside === "" ? to : absoluteFilePath(to, inside);
}

export interface RenamedPane {
	readonly paneId: string;
	readonly object: { readonly type: typeof FILE_OBJECT_TYPE; readonly id: string };
	/** The new name, for a pane showing the renamed file itself (not one inside a renamed folder). */
	readonly title?: string;
}

/** The panes showing a renamed file, or a file inside a renamed folder, with the object each should show now. */
export function renamedPanes(panes: readonly PaneFacts[], from: string, to: string): RenamedPane[] {
	return panes.flatMap((pane) => {
		const path = filePath(pane);
		const inside = path === undefined ? null : pathInside(path, from);
		if (inside === null) return [];
		if (inside === "") {
			return [{ paneId: pane.id, object: { type: FILE_OBJECT_TYPE, id: to }, title: basename(to) }];
		}
		return [
			{ paneId: pane.id, object: { type: FILE_OBJECT_TYPE, id: absoluteFilePath(to, inside) } },
		];
	});
}

export function panesUnder(panes: readonly PaneFacts[], entry: string): string[] {
	return panes.flatMap((pane) => {
		const path = filePath(pane);
		return path !== undefined && isAtOrUnder(path, entry) ? [pane.id] : [];
	});
}
