import {
	ListChevronsDownUpIcon,
	ListChevronsUpDownIcon,
	PanelRightCloseIcon,
	PanelRightOpenIcon,
	TriangleAlertIcon,
} from "lucide-react";

import { Spinner } from "@kilo-desktop/ui/components/spinner";
import { Button } from "@kilo-desktop/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kilo-desktop/ui/components/tooltip";

import { DiffSettingsMenu } from "./DiffSettingsMenu";

interface GitDiffHeaderProps {
	readonly addedLines: number;
	readonly collapseMode: "expanded" | "collapsed";
	readonly deletedLines: number;
	readonly fileCount: number;
	readonly loading: boolean;
	readonly onToggleCollapseMode: () => void;
	readonly onToggleTreeCollapsed: () => void;
	/**
	 * Why the latest refresh failed while the last result stays on screen.
	 * The sidebar's refresh button is the retry.
	 */
	readonly refreshError: string | null;
	readonly treeCollapsed: boolean;
}

/**
 * Toolbar atop the diff column. Relies on the shell-level `TooltipProvider`
 * (`AppSidebarLayout`) instead of a local one — same as kilo.shell's top bar.
 */
export function GitDiffHeader({
	addedLines,
	collapseMode,
	deletedLines,
	fileCount,
	loading,
	onToggleCollapseMode,
	onToggleTreeCollapsed,
	refreshError,
	treeCollapsed,
}: GitDiffHeaderProps) {
	return (
		<div className="flex h-10 shrink-0 items-center gap-2 px-2" data-qa-id="git-diff-header">
			<div className="text-muted-foreground flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-xs">
				{refreshError != null ? (
					<Tooltip>
						<TooltipTrigger
							render={
								<span
									aria-label="Couldn't refresh changes"
									className="text-warning inline-flex shrink-0"
									data-qa-id="git-diff-refresh-error"
									role="img"
									tabIndex={0}
								/>
							}
						>
							<TriangleAlertIcon aria-hidden="true" className="size-3.5" />
						</TooltipTrigger>
						<TooltipContent side="bottom">
							Showing the last loaded changes. {refreshError}
						</TooltipContent>
					</Tooltip>
				) : null}
				{fileCount > 0 ? (
					<span
						data-qa-id="git-diff-stats"
						title={`${fileCount} ${fileCount === 1 ? "file" : "files"} (+${addedLines} −${deletedLines})`}
						className="min-w-0 truncate tabular-nums"
					>
						<span>
							{fileCount} {fileCount === 1 ? "file" : "files"}
						</span>
						<span className="text-success ml-2">+{addedLines}</span>
						<span className="text-destructive ml-1">−{deletedLines}</span>
					</span>
				) : (
					<span className="min-w-0 truncate">{loading ? "Loading changes…" : "Changes"}</span>
				)}
				{loading ? <Spinner className="size-3.5 shrink-0" data-qa-id="git-diff-loading" /> : null}
			</div>
			<div className="flex shrink-0 items-center gap-1">
				<Tooltip>
					<TooltipTrigger
						render={
							<Button
								aria-label={collapseMode === "expanded" ? "Collapse all files" : "Expand all files"}
								data-qa-id="git-diff-collapse-all"
								onClick={onToggleCollapseMode}
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						{collapseMode === "expanded" ? <ListChevronsDownUpIcon /> : <ListChevronsUpDownIcon />}
					</TooltipTrigger>
					<TooltipContent side="bottom">
						{collapseMode === "expanded" ? "Collapse all files" : "Expand all files"}
					</TooltipContent>
				</Tooltip>
				<DiffSettingsMenu />
				<Tooltip>
					<TooltipTrigger
						render={
							<Button
								aria-label={treeCollapsed ? "Show file tree" : "Hide file tree"}
								aria-pressed={treeCollapsed}
								data-qa-id="git-diff-tree-toggle"
								onClick={onToggleTreeCollapsed}
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						{treeCollapsed ? <PanelRightOpenIcon /> : <PanelRightCloseIcon />}
					</TooltipTrigger>
					<TooltipContent side="bottom">
						{treeCollapsed ? "Show file tree" : "Hide file tree"}
					</TooltipContent>
				</Tooltip>
			</div>
		</div>
	);
}
