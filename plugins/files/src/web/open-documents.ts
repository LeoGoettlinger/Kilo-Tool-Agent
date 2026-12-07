import { createContext, useContext, useEffect, useLayoutEffect } from "react";

import type { DomainObjectHandle } from "@kilo-desktop/kernel";
import type { Pane } from "@kilo-desktop/plugin-work-sessions/contracts";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";

import type { OpenFiles, OpenFilesMoved } from "../contracts/index.js";
import { isAtOrUnder, movedPath } from "./explorer/entry-panes.js";

/** One mounted Files pane's document, read live. */
export interface OpenDocument {
	/** The absolute path of the file it shows; null while it shows none. */
	readonly path: () => string | null;
	readonly dirty: () => boolean;
	readonly saving: () => boolean;
	/** Follows a rename of its file to the absolute `path`, keeping unsaved edits. */
	readonly relocate: (path: string) => void;
	/** Asks the person whether the pane may close (unsaved edits); true closes it. */
	readonly confirmClose: () => Promise<boolean>;
}

export interface CloseRequest {
	readonly resolve: (close: boolean) => void;
}

type OpenFilesHandle = DomainObjectHandle<typeof OpenFiles>;

interface Registered {
	readonly workSessionId: string;
	readonly paneId: string;
	readonly document: OpenDocument;
}

interface Snapshot {
	readonly path: string | null;
	readonly dirty: boolean;
	readonly saving: boolean;
}

const key = (workSessionId: string, paneId: string) => `${workSessionId}\u0000${paneId}`;

const ignore = () => undefined;

/**
 * The window's mounted Files panes and the documents they show, by session
 * and pane, mirrored to main's `kilo.files/open-files` so other windows see
 * them too (a pane popped out into its own window, or the main window's
 * panes while the explorer is popped out). It answers, for the window:
 * - may a pane close (kilo.work-sessions asks the pane kind's `canClose`;
 *   only a dirty document asks the person);
 * - which panes, in any window, hold unsaved edits or are saving at or
 *   under an explorer entry (the delete dialog warns; a rename waits);
 * - which of its documents follow a renamed entry (VS Code's behaviour: the
 *   open file follows the rename with its edits intact). The renaming
 *   window moves its own at once and announces the move through main, so
 *   every window's documents follow before the panes change.
 * A pane mounted here is judged by its live document; one shown elsewhere
 * by what its window last reported. Panes that aren't kept alive unmount
 * while hidden, so only shown panes can hold unsaved edits; an unmounted
 * pane re-reads its file when it mounts.
 */
export class OpenDocuments {
	readonly #documents = new Map<string, Registered>();
	readonly #shared: () => OpenFilesHandle | null;

	constructor(shared: () => OpenFilesHandle | null = () => null) {
		this.#shared = shared;
	}

	register(workSessionId: string, paneId: string, document: OpenDocument): () => void {
		const id = key(workSessionId, paneId);
		const registered = { workSessionId, paneId, document };
		this.#documents.set(id, registered);
		return () => {
			if (this.#documents.get(id) !== registered) return;
			this.#documents.delete(id);
			this.#shared()?.methods.forget({ workSessionId, paneId }).catch(ignore);
		};
	}

	/** Tells other windows what one of this window's panes shows now. */
	publish(workSessionId: string, paneId: string, { path, dirty, saving }: Snapshot): void {
		const shared = this.#shared();
		if (!shared) return;
		const reported =
			path === null
				? shared.methods.forget({ workSessionId, paneId })
				: shared.methods.report({ workSessionId, paneId, path, dirty, saving });
		reported.catch(ignore);
	}

	/** Publishes every mounted pane again (after main dropped this window's, as when it loads). */
	republish(): void {
		for (const { workSessionId, paneId, document } of this.#documents.values()) {
			this.publish(workSessionId, paneId, {
				path: document.path(),
				dirty: document.dirty(),
				saving: document.saving(),
			});
		}
	}

	canClose = ({ workSessionId, pane }: { workSessionId: string; pane: Pane }): Promise<boolean> => {
		const document = this.#documents.get(key(workSessionId, pane.id))?.document;
		return document?.dirty() ? document.confirmClose() : Promise.resolve(true);
	};

	/** The session's documents mounted here showing the absolute `entry` or a file inside it. */
	under(workSessionId: string, entry: string): OpenDocument[] {
		return [...this.#documents.values()].flatMap((registered) => {
			if (registered.workSessionId !== workSessionId) return [];
			const path = registered.document.path();
			return path !== null && isAtOrUnder(path, entry) ? [registered.document] : [];
		});
	}

	/** Moves this window's documents of the session at or under `from` to where they are under `to`. */
	follow({ workSessionId, from, to }: OpenFilesMoved): void {
		for (const document of this.under(workSessionId, from)) {
			const path = document.path();
			const moved = path === null ? null : movedPath(path, from, to);
			if (moved !== null) document.relocate(moved);
		}
	}

	/** How many of the session's panes, in any window, hold unsaved edits at or under `entry`. */
	unsavedUnder(workSessionId: string, entry: string): number {
		return this.#panesUnder(workSessionId, entry, (snapshot) => snapshot.dirty).length;
	}

	/** Whether any of the session's panes, in any window, is saving a file at or under `entry`. */
	savingUnder(workSessionId: string, entry: string): boolean {
		return this.#panesUnder(workSessionId, entry, (snapshot) => snapshot.saving).length > 0;
	}

	#panesUnder(
		workSessionId: string,
		entry: string,
		matches: (snapshot: Snapshot) => boolean,
	): string[] {
		const local = [...this.#documents.values()].filter(
			(registered) => registered.workSessionId === workSessionId,
		);
		const localPaneIds = new Set(local.map(({ paneId }) => paneId));
		const elsewhere = (this.#shared()?.getState().documents ?? []).filter(
			(entry) => entry.workSessionId === workSessionId && !localPaneIds.has(entry.paneId),
		);
		const snapshots = [
			...local.map(({ paneId, document }) => ({
				paneId,
				path: document.path(),
				dirty: document.dirty(),
				saving: document.saving(),
			})),
			...elsewhere,
		];
		return snapshots.flatMap((snapshot) =>
			snapshot.path !== null && isAtOrUnder(snapshot.path, entry) && matches(snapshot)
				? [snapshot.paneId]
				: [],
		);
	}
}

export const OpenDocumentsContext = createContext<OpenDocuments | null>(null);

/** The window's open documents; null outside a Files runtime. */
export function useOpenDocuments(): OpenDocuments | null {
	return useContext(OpenDocumentsContext);
}

/**
 * Registers the pane's document for as long as it is mounted, always
 * reading the latest `document`, and publishes what it shows whenever its
 * file, unsaved edits or saving change.
 */
export function useOpenDocument(
	workSessionId: string,
	paneId: string,
	document: OpenDocument,
): void {
	const documents = useOpenDocuments();
	const latest = useLatestRef(document);
	useLayoutEffect(() => {
		if (!documents) return;
		return documents.register(workSessionId, paneId, {
			path: () => latest.current.path(),
			dirty: () => latest.current.dirty(),
			saving: () => latest.current.saving(),
			relocate: (path) => latest.current.relocate(path),
			confirmClose: () => latest.current.confirmClose(),
		});
	}, [documents, latest, paneId, workSessionId]);

	const path = document.path();
	const dirty = document.dirty();
	const saving = document.saving();
	useEffect(() => {
		documents?.publish(workSessionId, paneId, { path, dirty, saving });
	}, [dirty, documents, paneId, path, saving, workSessionId]);
}
