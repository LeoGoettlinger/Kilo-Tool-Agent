import type { ContextMenuItem, ContextMenuOpenContext } from "@pierre/trees";
import { useRef } from "react";

import { useExtensions } from "@kilo-desktop/kernel/web";
import { ResourceAction, shownResourceActions } from "@kilo-desktop/plugin-work-sessions/contracts";
import {
	ActionMenuGroups,
	type ActionMenuItem,
} from "@kilo-desktop/ui/components/action-menu-groups";
import { DropdownMenu, DropdownMenuContent } from "@kilo-desktop/ui/components/dropdown-menu";

import { absoluteFilePath, FILE_OBJECT_TYPE } from "../../contracts/panes.js";

/** Marks the menu's portaled popups as part of the tree's menu, so clicks in them aren't "outside". */
const MENU_ROOT = { "data-file-tree-context-menu-root": "true" } as const;

/** A tree row's path without the trailing `/` folders carry. */
export function entryPath(item: Pick<ContextMenuItem, "path">): string {
	return item.path.replace(/\/+$/u, "");
}

export interface ExplorerEntryCommands {
	open(item: ContextMenuItem): void;
	/** Starts the tree's inline rename; the menu has closed without returning focus. */
	rename(item: ContextMenuItem): void;
	delete(item: ContextMenuItem): void;
}

/**
 * The explorer's right-click menu for one row: Open, then the resource
 * actions any plugin offers for the file or folder (open with, reveal, add
 * to chat, copy path…) in their groups, then Rename and Delete. The tree
 * mounts it while open and positions it at `context.anchorRect`; closing it
 * any way hands control back to the tree once.
 */
export function ExplorerContextMenu({
	item,
	context,
	workSessionId,
	workspaceDirectory,
	commands,
}: {
	readonly item: ContextMenuItem;
	readonly context: ContextMenuOpenContext;
	readonly workSessionId: string;
	readonly workspaceDirectory: string;
	readonly commands: ExplorerEntryCommands;
}) {
	const closed = useRef(false);
	const close = (options?: { restoreFocus?: boolean }) => {
		if (closed.current) return;
		closed.current = true;
		context.close(options);
	};
	const resourceGroups = shownResourceActions(useExtensions(ResourceAction), {
		workSessionId,
		resources: [
			{
				ref: { type: FILE_OBJECT_TYPE, id: absoluteFilePath(workspaceDirectory, entryPath(item)) },
				directory: item.kind === "directory",
			},
		],
	});
	const actionsOf = (group: string) =>
		resourceGroups.find((shown) => shown.group === group)?.actions ?? [];
	const open: ActionMenuItem = {
		key: "open",
		id: "open",
		title: "Open",
		run: () => commands.open(item),
	};
	const rename: ActionMenuItem = {
		key: "rename",
		id: "rename",
		title: "Rename…",
		run: () => {
			close({ restoreFocus: false });
			commands.rename(item);
		},
	};
	const remove: ActionMenuItem = {
		key: "delete",
		id: "delete",
		title: "Delete",
		destructive: true,
		run: () => {
			close({ restoreFocus: false });
			commands.delete(item);
		},
	};
	const groups = [
		[open, ...actionsOf("open")],
		...resourceGroups
			.filter(({ group }) => group !== "open" && group !== "modify")
			.map(({ actions }) => actions),
		[rename, remove, ...actionsOf("modify")],
	];
	const anchorRect = context.anchorRect;
	const anchor = {
		getBoundingClientRect: () =>
			DOMRect.fromRect({
				x: anchorRect.left,
				y: anchorRect.top,
				width: anchorRect.width,
				height: anchorRect.height,
			}),
	};

	return (
		<DropdownMenu
			open
			modal={false}
			onOpenChange={(open) => {
				if (!open) close();
			}}
		>
			<DropdownMenuContent
				{...MENU_ROOT}
				anchor={anchor}
				data-qa-id="files-context-menu"
				finalFocus={false}
			>
				<ActionMenuGroups
					groups={groups}
					qaPrefix="files-context-menu"
					subContentProps={MENU_ROOT}
				/>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
