import { useState, type ComponentProps, type MouseEvent } from "react";

import { useExtensions, useKernel } from "@kilo-desktop/kernel/web";
import { ResourceAction } from "@kilo-desktop/plugin-work-sessions/contracts";
import { ActionMenuGroups } from "@kilo-desktop/ui/components/action-menu-groups";
import { DropdownMenu, DropdownMenuContent } from "@kilo-desktop/ui/components/dropdown-menu";
import { cn } from "@kilo-desktop/ui/lib/utils";

import { PierreFileIcon } from "../file-icons/PierreFileIcon.js";
import { fileLinkMenuGroups, type SelectedResourceAction } from "./file-link-menu.js";
import type { MarkdownFileLinkTarget } from "./markdown-file-links.js";

export interface FileLinkChipResourceMenu {
	readonly workSessionId: string;
	readonly onRunResourceAction?: (selected: SelectedResourceAction) => void | Promise<void>;
}

export type FileLinkChipProps = ComponentProps<"a"> & {
	readonly fileTarget: MarkdownFileLinkTarget;
	readonly parentSuffix?: string;
	readonly onOpenFile: (target: MarkdownFileLinkTarget) => void;
	readonly resourceMenu?: FileLinkChipResourceMenu;
};

interface Point {
	readonly x: number;
	readonly y: number;
}

function basename(path: string): string {
	return path.replaceAll("\\", "/").split("/").at(-1) ?? path;
}

function pointAnchor(point: Point) {
	return {
		getBoundingClientRect: () => DOMRect.fromRect({ x: point.x, y: point.y, width: 0, height: 0 }),
	};
}

/**
 * Mounted only while a chip's context menu is open so transcripts with many
 * file links avoid per-chip extension subscriptions, and every right-click
 * reads the latest cached resource choices (such as asynchronously discovered
 * external editors).
 */
function FileLinkMenuPopup({
	point,
	fileTarget,
	resourceMenu,
	onOpen,
	onClose,
}: {
	readonly point: Point;
	readonly fileTarget: MarkdownFileLinkTarget;
	readonly resourceMenu: FileLinkChipResourceMenu;
	readonly onOpen: () => void;
	readonly onClose: () => void;
}) {
	const groups = fileLinkMenuGroups({
		contributions: useExtensions(ResourceAction),
		workSessionId: resourceMenu.workSessionId,
		fileTarget,
		onOpen,
		...(resourceMenu.onRunResourceAction
			? { onRunResourceAction: resourceMenu.onRunResourceAction }
			: {}),
	});
	if (groups.length === 0) return null;

	return (
		<DropdownMenu
			open
			modal={false}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DropdownMenuContent
				anchor={pointAnchor(point)}
				data-qa-id="markdown-file-link-menu"
				finalFocus={false}
			>
				<ActionMenuGroups groups={groups} qaPrefix="markdown-file-link-menu" />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function FileLinkAnchor({
	fileTarget,
	parentSuffix,
	onOpenFile,
	href,
	onClick,
	className,
	children: _children,
	...props
}: Omit<FileLinkChipProps, "resourceMenu">) {
	const sourcePosition = fileTarget.line
		? `L${String(fileTarget.line)}${fileTarget.column ? `:C${String(fileTarget.column)}` : ""}`
		: null;

	return (
		<a
			{...props}
			href={href}
			title={props.title ?? fileTarget.relativePath}
			className={cn(
				"aui-md-a border-border-subtle bg-accent/40 text-foreground hover:bg-muted inline-flex max-w-full items-center gap-[0.33em] rounded-[0.5em] border px-[0.5em] py-[0.08em] align-middle text-[0.875em] leading-[1.1] font-medium no-underline transition-colors",
				className,
			)}
			data-qa-id="markdown-file-link"
			onClick={(event) => {
				onClick?.(event);
				if (
					event.defaultPrevented ||
					event.button !== 0 ||
					event.metaKey ||
					event.ctrlKey ||
					event.shiftKey ||
					event.altKey
				) {
					return;
				}
				event.preventDefault();
				onOpenFile(fileTarget);
			}}
		>
			<PierreFileIcon className="size-[1.17em] opacity-85" path={fileTarget.relativePath} />
			<span className="truncate leading-tight">
				{basename(fileTarget.relativePath)}
				{parentSuffix ? ` · ${parentSuffix}` : ""}
				{sourcePosition ? ` · ${sourcePosition}` : ""}
			</span>
		</a>
	);
}

function ResourceMenuFileLinkChip({
	resourceMenu,
	fileTarget,
	onOpenFile,
	onContextMenu,
	...props
}: Omit<FileLinkChipProps, "resourceMenu"> & {
	readonly resourceMenu: FileLinkChipResourceMenu;
}) {
	const kernel = useKernel();
	const [menuPoint, setMenuPoint] = useState<Point | null>(null);

	const openFile = () => onOpenFile(fileTarget);

	const handleContextMenu = (event: MouseEvent<HTMLAnchorElement>) => {
		onContextMenu?.(event);
		if (event.defaultPrevented) return;
		const groups = fileLinkMenuGroups({
			contributions: kernel.extensions.list(ResourceAction),
			workSessionId: resourceMenu.workSessionId,
			fileTarget,
			onOpen: openFile,
			...(resourceMenu.onRunResourceAction
				? { onRunResourceAction: resourceMenu.onRunResourceAction }
				: {}),
		});
		if (groups.length === 0) return;
		event.preventDefault();
		setMenuPoint({ x: event.clientX, y: event.clientY });
	};

	return (
		<>
			<FileLinkAnchor
				{...props}
				fileTarget={fileTarget}
				onContextMenu={handleContextMenu}
				onOpenFile={onOpenFile}
			/>
			{menuPoint ? (
				<FileLinkMenuPopup
					fileTarget={fileTarget}
					onClose={() => setMenuPoint(null)}
					onOpen={openFile}
					point={menuPoint}
					resourceMenu={resourceMenu}
				/>
			) : null}
		</>
	);
}

export function FileLinkChip({ resourceMenu, ...props }: FileLinkChipProps) {
	if (!resourceMenu) return <FileLinkAnchor {...props} />;
	return <ResourceMenuFileLinkChip {...props} resourceMenu={resourceMenu} />;
}
