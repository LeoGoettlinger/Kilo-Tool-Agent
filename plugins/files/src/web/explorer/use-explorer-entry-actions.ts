import { useDomainObject } from "@kilo-desktop/kernel/web";
import { Notifications } from "@kilo-desktop/plugin-shell/contracts";
import { Panes } from "@kilo-desktop/plugin-work-sessions/contracts";

import { Documents, OpenFiles } from "../../contracts/index.js";
import { absoluteFilePath } from "../../contracts/panes.js";
import { useOpenDocuments } from "../open-documents.js";
import { toastError } from "../report-error.js";
import { panesUnder, renamedPanes } from "./entry-panes.js";

/**
 * Renaming and trashing the explorer's entries through main's `documents`,
 * as VS Code does with open editors: a rename carries the work session's
 * open documents for the entry (or files inside it), in every window, to
 * the new path with their unsaved edits, then moves their panes; a rename
 * that would race a save in any window is refused. A trash closes the panes
 * showing what it removed in every window (the person confirmed, warned of
 * unsaved edits wherever they are). Failures are toasted. Paths are
 * relative to `workspaceDirectory`, `/`-separated, folders without a
 * trailing slash.
 */
export function useExplorerEntryActions({
	workSessionId,
	workspaceDirectory,
}: {
	readonly workSessionId: string;
	readonly workspaceDirectory: string;
}) {
	const documents = useDomainObject(Documents);
	const panes = useDomainObject(Panes);
	const notifications = useDomainObject(Notifications);
	const openDocuments = useOpenDocuments();
	const openFiles = useDomainObject(OpenFiles);
	const reportFailure = (title: string, error: unknown) => toastError(notifications, title, error);

	const sessionPanes = () => panes?.getState().byWorkSession[workSessionId]?.panes ?? [];

	const followRename = async (from: string, to: string) => {
		const moved = { workSessionId, from, to };
		openDocuments?.follow(moved);
		// Other windows' documents follow before their panes change below; a
		// failed announcement still moves the panes (those documents reopen).
		await openFiles?.methods.announceMove(moved).catch(() => undefined);
		if (!panes) return;
		await Promise.all(
			renamedPanes(sessionPanes(), from, to).map(({ paneId, object, title }) =>
				panes.methods.update({
					workSessionId,
					paneId,
					object,
					...(title ? { title, iconKey: title } : {}),
				}),
			),
		);
	};

	/** Renames the entry; true once main renamed it. */
	const rename = async (relativePath: string, newName: string): Promise<boolean> => {
		const from = absoluteFilePath(workspaceDirectory, relativePath);
		if (openDocuments?.savingUnder(workSessionId, from)) {
			reportFailure("Could not rename", new Error("Wait for the save to finish, then rename."));
			return false;
		}
		if (!documents) {
			reportFailure("Could not rename", new Error("Files are unavailable."));
			return false;
		}
		let renamed: { relativePath: string };
		try {
			renamed = await documents.methods.rename({ workspaceDirectory, relativePath, newName });
		} catch (error) {
			reportFailure("Could not rename", error);
			return false;
		}
		try {
			await followRename(from, absoluteFilePath(workspaceDirectory, renamed.relativePath));
		} catch (error) {
			reportFailure("Could not update the open tabs", error);
		}
		return true;
	};

	/** Reports a rename the tree refused before asking main (a name taken, a slash). */
	const reportRenameError = (message: string) =>
		reportFailure("Could not rename", new Error(message));

	const unsavedCount = (relativePath: string): number =>
		openDocuments?.unsavedUnder(
			workSessionId,
			absoluteFilePath(workspaceDirectory, relativePath),
		) ?? 0;

	const closePanesUnder = async (entry: string) => {
		if (!panes) return;
		await Promise.all(
			panesUnder(sessionPanes(), entry).map((paneId) =>
				panes.methods.close({ workSessionId, paneId }),
			),
		);
	};

	/** Moves the entry to the trash; true once main trashed it. */
	const trash = async (relativePath: string): Promise<boolean> => {
		if (!documents) {
			reportFailure("Could not move to the trash", new Error("Files are unavailable."));
			return false;
		}
		try {
			await documents.methods.trash({ workspaceDirectory, relativePath });
		} catch (error) {
			reportFailure("Could not move to the trash", error);
			return false;
		}
		try {
			await closePanesUnder(absoluteFilePath(workspaceDirectory, relativePath));
		} catch (error) {
			reportFailure("Could not close the open tabs", error);
		}
		return true;
	};

	return { rename, reportRenameError, trash, unsavedCount };
}
