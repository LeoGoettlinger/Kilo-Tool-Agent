import { resolveTheme } from "@pierre/diffs";
import { themeToTreeStyles, type ContextMenuItem } from "@pierre/trees";
import { FileTree, useFileTree, useFileTreeSearch } from "@pierre/trees/react";
import { CircleAlertIcon, FolderIcon, RefreshCwIcon, SearchIcon } from "lucide-react";
import {
	useEffect,
	useEffectEvent,
	useRef,
	useState,
	type CSSProperties,
	type MouseEvent as ReactMouseEvent,
} from "react";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@kilo-desktop/ui/components/alert-dialog";
import { Button } from "@kilo-desktop/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@kilo-desktop/ui/components/empty";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@kilo-desktop/ui/components/input-group";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@kilo-desktop/ui/components/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kilo-desktop/ui/components/tooltip";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import { currentPlatform, isWindows } from "@kilo-desktop/ui/lib/reveal-in-file-manager";

import type { FileGitStatusEntry } from "../../contracts/models.js";
import { FILE_ICONS } from "../file-icons/file-icons.js";
import { explorerRootTitle, folderName } from "./explorer-title.js";
import {
	entryPath,
	ExplorerContextMenu,
	type ExplorerEntryCommands,
} from "./ExplorerContextMenu.js";
import { useExplorerEntryActions } from "./use-explorer-entry-actions.js";
import { captureExpandedPaths } from "./tree-expansion.js";
import { useFileTreeWatcher } from "./file-tree-watcher.js";
import { useFilesTheme } from "../theme.js";

export interface FilesWorkspaceFolder {
	readonly path: string;
	readonly isPrimary: boolean;
}

interface FilesTreeProps {
	readonly paths: readonly string[];
	readonly loading: boolean;
	readonly truncated: boolean;
	readonly error: string | null;
	readonly gitStatusEntries: readonly FileGitStatusEntry[] | null;
	readonly activePath: string | null;
	readonly workspaceDirectory: string;
	readonly workspaceFolders: readonly FilesWorkspaceFolder[];
	readonly selectionSyncVersion: number;
	readonly workSessionId: string;
	readonly onOpenFile: (relativePath: string) => void;
	readonly onSelectWorkspaceFolder: (path: string) => void;
	readonly onRefresh: () => void;
}

export function FilesTree({
	workSessionId,
	paths,
	loading,
	truncated,
	error,
	gitStatusEntries,
	activePath,
	workspaceDirectory,
	workspaceFolders,
	selectionSyncVersion,
	onOpenFile,
	onSelectWorkspaceFolder,
	onRefresh,
}: FilesTreeProps) {
	const openFileRef = useLatestRef(onOpenFile);
	const syncingSelectionRef = useRef(false);
	const holdSelection = () => {
		syncingSelectionRef.current = true;
		queueMicrotask(() => {
			syncingSelectionRef.current = false;
		});
	};
	const entryActions = useExplorerEntryActions({ workSessionId, workspaceDirectory });
	/** What the delete dialog shows; kept through its close animation, cleared after. */
	const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);
	/** Bumped to put the tree back to `paths` (a failed rename already shows the new name). */
	const [resetVersion, setResetVersion] = useState(0);
	const renameEntryRef = useLatestRef((sourcePath: string, destinationPath: string) => {
		const newName = destinationPath.split("/").at(-1) ?? destinationPath;
		void entryActions.rename(sourcePath, newName).then((renamed) => {
			if (!renamed) setResetVersion((version) => version + 1);
		});
	});
	const renameErrorRef = useLatestRef(entryActions.reportRenameError);
	const { model } = useFileTree({
		paths: [],
		density: "compact",
		icons: FILE_ICONS,
		flattenEmptyDirectories: true,
		initialExpansion: "closed",
		fileTreeSearchMode: "hide-non-matches",
		search: false,
		unsafeCSS: `
			[data-type="item"] {
				--truncate-marker-background-color: var(--muted, var(--background, var(--trees-theme-sidebar-bg)));
				--truncate-marker-fade-in-duration: 0s;
			}

			/* The tree shows the "…" marker when its cell is taller than 1lh, but at
			   fractional zoom (e.g. 80%, 110%) sub-pixel rounding makes an unwrapped
			   cell ~24.02px vs 24px, so every row gets a marker. A real overflow
			   wraps to 2lh, so test against 1.5lh instead.
			   https://github.com/pierrecomputer/pierre/issues/816 */
			[data-truncate-marker] {
				opacity: 0;
			}

			@container measure (height > 1.5lh) {
				[data-truncate-marker] {
					opacity: 1;
				}
			}

			/* The inherited app scrollbar-color disables the tree's 6px
			   ::-webkit-scrollbar, so a stable gutter would reserve a full-width
			   strip; only take the space while overflowing. */
			[data-file-tree-virtualized-scroll="true"] {
				scrollbar-gutter: auto;
				scrollbar-width: thin;
				padding-inline: max(calc(var(--trees-padding-inline) - var(--trees-item-margin-x)), 0px);
			}

			button[data-type="item"][data-item-type="file"]::before {
				display: none;
			}

			[data-item-type="file"][data-item-path$=".ipynb" i] [data-item-section="icon"] {
				color: light-dark(#d47628, #ffa359);
			}
		`,
		onSelectionChange(selectedPaths) {
			if (syncingSelectionRef.current) return;
			const selected = selectedPaths.at(-1);
			if (selected && !selected.endsWith("/")) openFileRef.current(selected);
		},
		renaming: {
			// Starting and finishing a rename select the row; that is not the person opening it.
			canRename: () => {
				holdSelection();
				return true;
			},
			onRename: ({ sourcePath, destinationPath }) => {
				holdSelection();
				renameEntryRef.current(sourcePath, destinationPath);
			},
			onError: (message) => renameErrorRef.current(message),
		},
	});
	const search = useFileTreeSearch(model);
	const [treeStyles, setTreeStyles] = useState<CSSProperties>({});
	useFileTreeWatcher(workspaceDirectory);
	const { mode, shiki } = useFilesTheme();
	const folderOptions = workspaceFolders.map(({ path }) => ({
		value: path,
		label: explorerRootTitle(path, workspaceFolders),
	}));

	// resetPaths collapses to the baseline, so re-plant the expansion the
	// model had before the new list lands (first mount captures nothing).
	const resetTree = useEffectEvent(
		(tree: typeof model, next: readonly string[], _resetVersion: number) => {
			tree.resetPaths(next, { initialExpandedPaths: captureExpandedPaths(tree) });
		},
	);
	useEffect(() => {
		resetTree(model, paths, resetVersion);
	}, [model, paths, resetVersion]);

	useEffect(() => {
		model.setGitStatus(gitStatusEntries ?? undefined);
	}, [model, gitStatusEntries]);

	// Mirrors the active file into the tree's selection. Re-run when the paths
	// reset (the item may only exist now) and when the host asks for a re-sync.
	const selectActivePath = useEffectEvent(
		(tree: typeof model, path: string, _paths: readonly string[], _syncVersion: number) => {
			const item = tree.getItem(path);
			if (!item) return;
			holdSelection();
			for (const selected of tree.getSelectedPaths()) tree.getItem(selected)?.deselect();
			item.select();
		},
	);
	useEffect(() => {
		if (activePath) selectActivePath(model, activePath, paths, selectionSyncVersion);
	}, [activePath, model, paths, selectionSyncVersion]);

	useEffect(() => {
		let active = true;
		void resolveTheme(shiki).then(
			(resolved) => {
				if (active) setTreeStyles(themeToTreeStyles(resolved) as CSSProperties);
			},
			() => {
				if (active) setTreeStyles({ colorScheme: mode });
			},
		);
		return () => {
			active = false;
		};
	}, [mode, shiki]);

	const entryCommands: ExplorerEntryCommands = {
		open: (item) => {
			if (item.kind === "file") {
				openFileRef.current(item.path);
				return;
			}
			const folder = model.getItem(item.path);
			if (folder && "toggle" in folder) folder.toggle();
		},
		rename: (item) => {
			model.startRenaming(item.path);
		},
		delete: (item) => {
			setPendingDelete({ item, unsavedCount: entryActions.unsavedCount(entryPath(item)) });
			setDeleteOpen(true);
		},
	};
	// The row goes at once; the watcher's list refresh then confirms it.
	const trashPendingDelete = () => {
		const item = pendingDelete?.item;
		setDeleteOpen(false);
		if (!item) return;
		void entryActions.trash(entryPath(item)).then((trashed) => {
			if (trashed)
				model.remove(item.path, item.kind === "directory" ? { recursive: true } : undefined);
		});
	};

	// The tree only reports selection *changes*, so clicking the already-selected
	// file (e.g. after its pane was closed) would otherwise do nothing. Capture
	// runs before the tree's own row handler, while the selection is still the
	// pre-click one.
	const reopenSelectedFileOnClick = (event: ReactMouseEvent) => {
		if (!isPlainSingleClick(event)) return;
		const path = clickedFileRowPath(event.nativeEvent);
		if (!path) return;
		const selected = model.getSelectedPaths();
		if (selected.length === 1 && selected[0] === path) openFileRef.current(path);
	};

	return (
		// The capture only re-opens an already-selected row on mouse click; the tree
		// handles keyboard activation of its rows itself.
		// react-doctor-disable-next-line react-doctor/click-events-have-key-events
		<div
			className="flex min-h-0 min-w-0 flex-1 flex-col bg-transparent"
			data-qa-id="files-explorer"
			onClickCapture={reopenSelectedFileOnClick}
		>
			{folderOptions.length > 1 ? (
				<div className="shrink-0 px-2 pt-1.5">
					<Select
						items={folderOptions}
						value={workspaceDirectory}
						onValueChange={(value) => {
							if (value && value !== workspaceDirectory) onSelectWorkspaceFolder(value);
						}}
					>
						<SelectTrigger
							aria-label="Workspace folder"
							className="w-full min-w-0 text-sm"
							data-qa-id="files-folder-select"
							size="sm"
						>
							<FolderIcon className="text-muted-foreground size-3.5" />
							<SelectValue>
								{(value) =>
									folderOptions.find((option) => option.value === value)?.label ?? folderName(value)
								}
							</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{folderOptions.map((option) => (
									<SelectItem
										aria-description={option.value}
										key={option.value}
										value={option.value}
									>
										<span className="min-w-0 truncate">{option.label}</span>
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</div>
			) : null}
			<div className="flex h-10 shrink-0 items-center gap-1 px-2">
				<InputGroup size="sm" variant="filled" className="min-w-0 flex-1">
					<InputGroupInput
						type="search"
						aria-label="Search workspace files"
						data-qa-id="files-search"
						placeholder="Search files"
						value={search.value}
						onChange={(event) => {
							const value = event.currentTarget.value;
							if (value.trim()) search.setValue(value);
							else search.close();
						}}
					/>
					<InputGroupAddon>
						<SearchIcon aria-hidden="true" />
					</InputGroupAddon>
				</InputGroup>
				<Tooltip disableHoverablePopup>
					<TooltipTrigger
						render={
							<Button
								aria-label="Refresh files"
								data-qa-id="files-refresh"
								disabled={loading}
								onClick={onRefresh}
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						<RefreshCwIcon className={loading ? "animate-spin" : undefined} />
					</TooltipTrigger>
					<TooltipContent side="bottom">Refresh files</TooltipContent>
				</Tooltip>
			</div>
			{truncated ? (
				<p className="text-muted-foreground text-2xs px-3 py-1.5">
					Showing the first 25,000 entries.
				</p>
			) : null}
			{error ? (
				<Empty data-qa-id="files-list-error">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<CircleAlertIcon aria-hidden="true" />
						</EmptyMedia>
						<EmptyTitle>Could not load files</EmptyTitle>
						<EmptyDescription>{error}</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : !loading && paths.length === 0 ? (
				<Empty data-qa-id="files-empty">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<FolderIcon aria-hidden="true" />
						</EmptyMedia>
						<EmptyTitle>No files</EmptyTitle>
						<EmptyDescription>This workspace has no files to display.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<FileTree
					aria-label="Workspace files"
					className="min-h-0 flex-1 overflow-hidden py-2"
					data-qa-id="files-tree"
					model={model}
					renderContextMenu={(item, context) => (
						<ExplorerContextMenu
							commands={entryCommands}
							context={context}
							item={item}
							workSessionId={workSessionId}
							workspaceDirectory={workspaceDirectory}
						/>
					)}
					style={{
						...treeStyles,
						backgroundColor: "transparent",
						borderColor: "var(--border)",
						color: "var(--foreground)",
						["--trees-fg-override" as string]: "var(--foreground)",
						["--trees-bg-override" as string]: "transparent",
						["--trees-bg-muted-override" as string]:
							"color-mix(in oklab, var(--foreground) 5%, transparent)",
						["--trees-selected-bg-override" as string]:
							"color-mix(in oklab, var(--foreground) 5%, transparent)",
						["--trees-border-color-override" as string]: "var(--border)",
						["--trees-focus-ring-color-override" as string]: "var(--ring)",
						["--trees-padding-inline-override" as string]: "8px",
						["--trees-selected-focused-border-color-override" as string]: "var(--ring)",
						["--trees-scrollbar-thumb-override" as string]: "var(--app-scrollbar-thumb)",
					}}
				/>
			)}
			<DeleteEntryDialog
				open={deleteOpen}
				pending={pendingDelete}
				onCancel={() => setDeleteOpen(false)}
				onClosed={() => setPendingDelete(null)}
				onConfirm={trashPendingDelete}
			/>
		</div>
	);
}

/** "Move to Recycle Bin" on Windows, "Move to Trash" elsewhere (VS Code's wording). */
function trashLabel(platform = currentPlatform()): string {
	return isWindows(platform) ? "Move to Recycle Bin" : "Move to Trash";
}

interface PendingDelete {
	readonly item: ContextMenuItem;
	readonly unsavedCount: number;
}

/** VS Code's warning when a delete would discard unsaved edits; null when none would. */
function unsavedWarning({ item, unsavedCount }: PendingDelete): string | null {
	if (unsavedCount === 0) return null;
	if (item.kind !== "directory") return `“${item.name}” has unsaved changes.`;
	return unsavedCount === 1
		? `“${item.name}” contains 1 file with unsaved changes.`
		: `“${item.name}” contains ${unsavedCount} files with unsaved changes.`;
}

function DeleteEntryDialog({
	open,
	pending,
	onCancel,
	onClosed,
	onConfirm,
}: {
	readonly open: boolean;
	readonly pending: PendingDelete | null;
	readonly onCancel: () => void;
	/** After the close animation, so the text doesn't change while it fades. */
	readonly onClosed: () => void;
	readonly onConfirm: () => void;
}) {
	const item = pending?.item;
	const folder = item?.kind === "directory";
	const warning = pending ? unsavedWarning(pending) : null;
	return (
		<AlertDialog
			open={open && pending !== null}
			onOpenChange={(next) => {
				if (!next) onCancel();
			}}
			onOpenChangeComplete={(next) => {
				if (!next) onClosed();
			}}
		>
			<AlertDialogContent data-qa-id="files-delete-dialog">
				<AlertDialogHeader>
					<AlertDialogTitle>
						Delete {folder ? "folder" : "file"} “{item?.name}”?
					</AlertDialogTitle>
					<AlertDialogDescription>
						{folder ? "The folder and everything in it" : "The file"} will be moved to the trash.
						You can restore it from there.
						{warning ? (
							<>
								{" "}
								<span data-qa-id="files-delete-unsaved">{warning} They will be lost.</span>
							</>
						) : null}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel data-qa-id="files-delete-cancel">Cancel</AlertDialogCancel>
					<AlertDialogAction
						data-qa-id="files-delete-confirm"
						onClick={onConfirm}
						variant="destructive"
					>
						{trashLabel()}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

function isPlainSingleClick(event: ReactMouseEvent): boolean {
	return (
		event.button === 0 &&
		event.detail <= 1 &&
		!event.metaKey &&
		!event.ctrlKey &&
		!event.shiftKey &&
		!event.altKey
	);
}

// Rows live in the tree's open shadow root, so the React event target is
// retargeted to the host; composedPath() still reaches the row button.
function clickedFileRowPath(event: MouseEvent): string | null {
	for (const node of event.composedPath()) {
		if (!(node instanceof Element)) continue;
		if (node.matches('button[data-type="item"][data-item-type="file"]')) {
			return node.getAttribute("data-item-path");
		}
	}
	return null;
}
