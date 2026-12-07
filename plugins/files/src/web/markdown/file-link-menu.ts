import type { Contribution } from "@kilo-desktop/kernel";
import {
	shownResourceActions,
	type ResourceAction,
	type ResourceActionGroup,
	type ResourceActionTarget,
	type ShownResourceAction,
} from "@kilo-desktop/plugin-work-sessions/contracts";
import type { ActionMenuItem } from "@kilo-desktop/ui/components/action-menu-groups";

import { absoluteFilePath, FILE_OBJECT_TYPE } from "../../contracts/panes.js";
import type { MarkdownFileLinkTarget } from "./markdown-file-links.js";

export function fileLinkResourceTarget(
	workSessionId: string,
	workspaceDirectory: string,
	relativePath: string,
): ResourceActionTarget {
	return {
		workSessionId,
		resources: [
			{
				ref: {
					type: FILE_OBJECT_TYPE,
					id: absoluteFilePath(workspaceDirectory, relativePath),
				},
			},
		],
	};
}

export interface SelectedResourceAction {
	readonly contribution: Contribution<typeof ResourceAction>;
	readonly group: ResourceActionGroup;
	readonly choiceId?: string;
}

/**
 * Builds the right-click menu groups for a markdown file link chip: Open
 * followed by every applicable `kilo.work-sessions/resource-action` in group
 * order. Returns empty when no resource actions apply, so chips stay plain
 * links if no actions are registered.
 */
export function fileLinkMenuGroups({
	contributions,
	workSessionId,
	fileTarget,
	onOpen,
	onRunResourceAction,
}: {
	readonly contributions: readonly Contribution<typeof ResourceAction>[];
	readonly workSessionId: string;
	readonly fileTarget: MarkdownFileLinkTarget;
	readonly onOpen: () => void;
	/**
	 * Intercepts resource-action clicks when the chip must resolve a potentially
	 * ambiguous path before running the contribution on the resolved target.
	 */
	readonly onRunResourceAction?: (selected: SelectedResourceAction) => void | Promise<void>;
}): readonly (readonly ActionMenuItem[])[] {
	const target = fileLinkResourceTarget(
		workSessionId,
		fileTarget.workspaceDirectory,
		fileTarget.relativePath,
	);
	const resourceGroups = shownResourceActions(contributions, target);
	if (resourceGroups.length === 0) return [];

	const byKey = onRunResourceAction
		? new Map<string, Contribution<typeof ResourceAction>>(
				contributions.map((contribution) => [contribution.key, contribution]),
			)
		: null;

	const wrap = (
		group: ResourceActionGroup,
		actions: readonly ShownResourceAction[],
	): ActionMenuItem[] =>
		actions.map((action) => {
			const contribution = byKey?.get(action.key);
			if (!onRunResourceAction || !contribution) return action;
			return {
				...action,
				run: (choiceId?: string) =>
					onRunResourceAction({
						contribution,
						group,
						...(choiceId !== undefined ? { choiceId } : {}),
					}),
			};
		});

	const openItem: ActionMenuItem = {
		key: "open",
		id: "open",
		title: "Open",
		run: onOpen,
	};
	const openGroup = resourceGroups.find(({ group }) => group === "open");
	return [
		[openItem, ...(openGroup ? wrap("open", openGroup.actions) : [])],
		...resourceGroups
			.filter(({ group }) => group !== "open")
			.map(({ group, actions }) => wrap(group, actions)),
	];
}
