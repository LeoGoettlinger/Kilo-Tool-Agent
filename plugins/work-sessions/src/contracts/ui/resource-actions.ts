import { z } from "zod";

import {
	defineExtensionPoint,
	implementation,
	type Contribution,
	type ObjectRef,
} from "@kilo-desktop/kernel";

/**
 * Actions on an object a surface shows (a file or folder today), offered
 * wherever it is shown: a pane tab's menu, the Files explorer's menu.
 * kilo.work-sessions contributes its own (copy path, copy relative path,
 * reveal); other plugins add theirs (kilo.files' open with, add to chat).
 */

/** One object an action acts on; `directory` marks a folder (file refs name both). */
export interface Resource {
	readonly ref: ObjectRef;
	readonly directory?: boolean;
}

export interface ResourceActionTarget {
	/** The work session the surface belongs to; paths resolve against its folders. */
	readonly workSessionId: string;
	/** What the action acts on: one resource for now, several once surfaces pass a selection. */
	readonly resources: readonly Resource[];
}

/** One choice in an action's submenu (an editor for "Open with"). */
export interface ResourceActionChoice {
	readonly id: string;
	readonly title: string;
}

export interface ResourceActionImplementation {
	/** Runs the action; given the picked choice when it has `choices`. */
	run(target: ResourceActionTarget, choiceId?: string): void | Promise<void>;
	appliesTo?(target: ResourceActionTarget): boolean;
	/** The label, when it depends on the platform (`Show in Finder`); else the metadata title. */
	title?(): string;
	/**
	 * Makes the action a submenu of these choices; none hides it. Synchronous:
	 * a contributor whose choices load slowly caches them ahead of time.
	 */
	choices?(target: ResourceActionTarget): readonly ResourceActionChoice[];
}

/** Groups in menu order; surfaces put a separator between groups that show. */
export const RESOURCE_ACTION_GROUPS = ["open", "chat", "path", "modify"] as const;
export type ResourceActionGroup = (typeof RESOURCE_ACTION_GROUPS)[number];

export const ResourceAction = defineExtensionPoint({
	id: "kilo.work-sessions/resource-action",
	kind: "additive",
	description: "An action on a file or folder, wherever it is shown.",
	metadata: z.object({
		title: z.string(),
		group: z.enum(RESOURCE_ACTION_GROUPS),
		/** Order inside the group, lowest first. */
		order: z.number().default(0),
	}),
	implementation: implementation<ResourceActionImplementation>("renderer"),
});

/** The one resource of a single-resource target; undefined for a selection or none. */
export function singleResource(target: ResourceActionTarget): Resource | undefined {
	return target.resources.length === 1 ? target.resources[0] : undefined;
}

/** A resource action ready to show for one target. */
export interface ShownResourceAction {
	readonly key: string;
	/** The contribution's local id, for test ids. */
	readonly id: string;
	readonly title: string;
	/** Present for a submenu; never empty. */
	readonly choices?: readonly ResourceActionChoice[];
	run(choiceId?: string): void | Promise<void>;
}

export interface ShownResourceActionGroup {
	readonly group: ResourceActionGroup;
	readonly actions: readonly ShownResourceAction[];
}

/**
 * The actions that apply to `target`, grouped in menu order (empty groups
 * left out) and ordered inside each group. A contribution whose code throws
 * is left out, so one broken plugin can't break the menu.
 */
export function shownResourceActions(
	contributions: readonly Contribution<typeof ResourceAction>[],
	target: ResourceActionTarget,
): ShownResourceActionGroup[] {
	const shown = contributions.flatMap((contribution) => {
		const action = contribution.implementation;
		if (!action) return [];
		try {
			if (action.appliesTo && !action.appliesTo(target)) return [];
			const choices = action.choices?.(target);
			if (choices && choices.length === 0) return [];
			return [
				{
					contribution,
					action: {
						key: contribution.key,
						id: contribution.id,
						title: action.title?.() ?? contribution.metadata.title,
						...(choices ? { choices } : {}),
						run: (choiceId?: string) => action.run(target, choiceId),
					} satisfies ShownResourceAction,
				},
			];
		} catch {
			return [];
		}
	});
	return RESOURCE_ACTION_GROUPS.map((group) => ({
		group,
		actions: shown
			.filter(({ contribution }) => contribution.metadata.group === group)
			.sort((a, b) => a.contribution.metadata.order - b.contribution.metadata.order)
			.map(({ action }) => action),
	})).filter(({ actions }) => actions.length > 0);
}
