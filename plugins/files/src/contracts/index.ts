import { z } from "zod";

import { defineDomainObject, method, type PluginDefinitions } from "@kilo-desktop/kernel";

import {
	existingPathsInputSchema,
	externalEditorIdSchema,
	fileGitStatusEntrySchema,
	fileInputSchema,
	fileLinkResolutionSchema,
	fileReadResultSchema,
	filesListResultSchema,
	fileWriteResultSchema,
	listInputSchema,
	openExternalEditorInputSchema,
	openFileForgetSchema,
	openFileReportSchema,
	openFileSchema,
	openFilesMovedSchema,
	renameInputSchema,
	renameResultSchema,
	writeInputSchema,
} from "./models";

export * from "./models";
export * from "./panes";

/**
 * kilo.files' public surface: the Files pane kind (`kilo.files/files`), an
 * opener for `kilo.work-sessions/file` objects, `@` file mentions, file links
 * in the agent's replies, the `open` agent tool, and `documents` — listing,
 * reading and saving files inside workspace folders, checked against
 * `kilo.work-sessions/workspaces` on every call.
 */
export const FILES_PLUGIN_ID = "kilo.files";

/** The agent tool that shows a file (origin's id, kept for its wire name `desktop_files_open`). */
export const OPEN_FILE_TOOL_ID = "open";

/** kilo.files' commands, by key (origin's ids, so saved keybindings keep working). */
export const FILES_COMMANDS = {
	open: "kilo.files/open",
	/** Enters Focus on the active Markdown preview, or exits it (⌘⇧F). */
	toggleFocus: "kilo.files/toggle-focus",
} as const;

/** The telemetry events kilo.files declares (`kernel/telemetry-event` ids). */
export const FILES_TELEMETRY_EVENTS = {
	fileOpened: "file-opened",
	notebookOpened: "notebook-opened",
	focusEntered: "focus-entered",
	focusExited: "focus-exited",
	focusEntryFailed: "focus-entry-failed",
	readingControlOpened: "reading-control-opened",
	readingSettingChanged: "reading-setting-changed",
} as const;

/** Files inside workspace folders, read, written, renamed and trashed in main. */
export const Documents = defineDomainObject({
	id: "kilo.files/documents",
	home: "main",
	description: "Listing, reading and saving files inside workspace folders.",
	state: z.object({}),
	methods: {
		/** Every path in the folder (folders end in `/`), sorted; capped. */
		list: method(listInputSchema, filesListResultSchema),
		/**
		 * The folder's files only, skipping gitignored paths (`node_modules`,
		 * `.venv`, …) and nested worktrees, sorted; capped. What `@` mentions offer.
		 */
		listFiles: method(listInputSchema, filesListResultSchema),
		/** Finds a file a link names: exactly, or by its path's ending. */
		resolveFileLink: method(fileInputSchema, fileLinkResolutionSchema),
		/** Which of the paths are files inside the folder. */
		existingPaths: method(existingPathsInputSchema, z.object({ paths: z.array(z.string()) })),
		read: method(fileInputSchema, fileReadResultSchema),
		/** Saves text over the revision the caller read, unless `force`. */
		write: method(writeInputSchema, fileWriteResultSchema),
		/** Version control status of the folder's files; null outside a repository root. */
		gitStatus: method(
			listInputSchema,
			z.object({ entries: z.array(fileGitStatusEntrySchema) }).nullable(),
		),
		listExternalEditors: method(
			z.undefined(),
			z.object({ editors: z.array(externalEditorIdSchema) }),
		),
		openExternalEditor: method(
			openExternalEditorInputSchema,
			z.object({ opened: z.literal(true) }),
		),
		/** Renames a file or folder inside its folder; refuses a name already taken. */
		rename: method(renameInputSchema, renameResultSchema),
		trash: method(fileInputSchema, z.object({ trashed: z.literal(true) })),
	},
});

/**
 * The documents Files panes show in every window, so a window can tell
 * which hold unsaved edits or are saving wherever they are shown, and
 * renames every window's open documents follow. Each window reports its own
 * panes (main records the reporting window); a window's entries go when it
 * closes or reloads, and an entry goes with its pane.
 */
export const OpenFiles = defineDomainObject({
	id: "kilo.files/open-files",
	home: "main",
	description: "The files Files panes show in every window, and whether they hold unsaved edits.",
	state: z.object({ documents: z.array(openFileSchema) }),
	methods: {
		/** Records what one of the calling window's panes shows. */
		report: method(openFileReportSchema, z.undefined()),
		/** Drops one of the calling window's panes. */
		forget: method(openFileForgetSchema, z.undefined()),
		/** Drops every pane of the calling window (a window that just loaded). */
		reset: method(z.undefined(), z.undefined()),
		/** Announces a renamed entry (`moved`) before its panes change, for every window's documents to follow. */
		announceMove: method(openFilesMovedSchema, z.undefined()),
	},
	events: {
		moved: openFilesMovedSchema,
	},
});

export const FILES_DEFINITIONS: PluginDefinitions = {
	domainObjects: [Documents, OpenFiles],
};
