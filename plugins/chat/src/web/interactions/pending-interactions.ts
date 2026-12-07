import type {
	OpenCodePermissionRequest,
	OpenCodeQuestionRequest,
	OpenCodeThreadState,
} from "@assistant-ui/react-opencode";

import {
	childSessionIdFromTaskPart,
	subagentTaskTitle,
	walkSessionTree,
} from "../subagents/subagent-state";

/**
 * Prompts (permissions + questions) waiting on the user across a chat's
 * session family: the chat's own session plus every subagent below it.
 * OpenCode raises a subagent's prompt on the child session, and the runtime
 * only exposes the root session's prompts, so without this walk a subagent
 * blocks silently.
 */
export type PendingInteractions = {
	/** The chat's own session; prompts from any other session came from a subagent. */
	rootSessionId: string | undefined;
	/** The transcript's own session (the scoped subagent's session, else `rootSessionId`). */
	activeSessionId: string | undefined;
	permissions: readonly OpenCodePermissionRequest[];
	questions: readonly OpenCodeQuestionRequest[];
	/** Display titles for subagent sessions that currently hold a prompt. */
	subagentTitles: ReadonlyMap<string, string>;
};

export const EMPTY_PENDING_INTERACTIONS: PendingInteractions = {
	rootSessionId: undefined,
	activeSessionId: undefined,
	permissions: [],
	questions: [],
	subagentTitles: new Map(),
};

type OwnPendingInteractions = {
	permissions: readonly OpenCodePermissionRequest[];
	questions: readonly OpenCodeQuestionRequest[];
};

const sameItems = <T>(left: readonly T[], right: readonly T[]) =>
	left.length === right.length && left.every((item, index) => item === right[index]);

/** Whether two collections hold the same prompts, so a consumer needn't re-render. */
export function samePendingInteractions(
	left: PendingInteractions,
	right: PendingInteractions,
): boolean {
	return (
		left === right ||
		(left.rootSessionId === right.rootSessionId &&
			left.activeSessionId === right.activeSessionId &&
			sameItems(left.permissions, right.permissions) &&
			sameItems(left.questions, right.questions) &&
			left.subagentTitles.size === right.subagentTitles.size &&
			[...left.subagentTitles].every(([id, title]) => right.subagentTitles.get(id) === title))
	);
}

const byAskedAt = (a: { askedAt: number }, b: { askedAt: number }) => a.askedAt - b.askedAt;

function taskTitleForChild(
	parent: OpenCodeThreadState,
	childSessionId: string,
): string | undefined {
	for (const messageId of parent.messageOrder) {
		for (const part of parent.messagesById[messageId]?.parts ?? []) {
			if (childSessionIdFromTaskPart(part) === childSessionId) return subagentTaskTitle(part);
		}
	}
	return undefined;
}

/**
 * Collects pending prompts for the chat rooted at `state`.
 *
 * - `scopeSessionId` narrows the walk to one subagent and its descendants
 *   (the subagent pane); omit it for the whole family (the chat composer).
 * - `own` is the root session's prompts as the runtime reports them; when
 *   given (unscoped only) it replaces the root state's own pending records.
 */
export function collectPendingInteractions({
	state,
	scopeSessionId,
	own,
}: {
	state: OpenCodeThreadState | undefined;
	scopeSessionId?: string | undefined;
	own?: OwnPendingInteractions | undefined;
}): PendingInteractions {
	const permissions: OpenCodePermissionRequest[] = [];
	const questions: OpenCodeQuestionRequest[] = [];
	const subagentTitles = new Map<string, string>();

	if (!scopeSessionId && own) {
		permissions.push(...own.permissions);
		questions.push(...own.questions);
	}

	if (state) {
		const inScope = new Set<string>();
		for (const { state: session, parent } of walkSessionTree(state)) {
			const isRoot = session === state;
			const scoped =
				!scopeSessionId ||
				session.sessionId === scopeSessionId ||
				(parent !== undefined && inScope.has(parent.sessionId));
			if (!scoped) continue;
			inScope.add(session.sessionId);
			if (isRoot && own) continue;

			const ownPermissions = Object.values(session.interactions.permissions.pending);
			const ownQuestions = Object.values(session.interactions.questions.pending);
			if (ownPermissions.length === 0 && ownQuestions.length === 0) continue;
			permissions.push(...ownPermissions);
			questions.push(...ownQuestions);
			if (isRoot || !parent) continue;
			const title = taskTitleForChild(parent, session.sessionId) ?? session.session?.title;
			if (title) subagentTitles.set(session.sessionId, title);
		}
	}

	const activeSessionId = scopeSessionId ?? state?.sessionId;
	if (permissions.length === 0 && questions.length === 0) {
		return state || scopeSessionId
			? { ...EMPTY_PENDING_INTERACTIONS, rootSessionId: state?.sessionId, activeSessionId }
			: EMPTY_PENDING_INTERACTIONS;
	}
	return {
		rootSessionId: state?.sessionId,
		activeSessionId,
		permissions: permissions.toSorted(byAskedAt),
		questions: questions.toSorted(byAskedAt),
		subagentTitles,
	};
}

export type SubagentOrigin = { title: string | undefined };

/** Where a prompt came from when it is not the chat's own session; `undefined` for the chat itself. */
export function subagentOriginOf(
	interactions: PendingInteractions,
	sessionId: string | undefined,
): SubagentOrigin | undefined {
	if (!interactions.rootSessionId || !sessionId || sessionId === interactions.rootSessionId) {
		return undefined;
	}
	return { title: interactions.subagentTitles.get(sessionId) };
}

export type VisibleInteractionPrompts = Pick<PendingInteractions, "permissions" | "questions"> & {
	readonly activeSessionId?: string | undefined;
};

const RUNNING_STATUS = { type: "running" } as const;

/**
 * Whether a tool call owns a pending prompt that is actually shown to the user.
 *
 * `@assistant-ui/react-opencode` marks the whole assistant message
 * `"requires-action"` while any permission or question is pending, and
 * `@assistant-ui/core` copies that status onto every in-flight tool call in the
 * message. That includes both auto-approved permissions (hidden while main
 * answers them) and sibling parallel tools that are still running normally.
 */
function toolHasVisiblePrompt(
	toolCallId: string | undefined,
	interactions: VisibleInteractionPrompts,
): boolean {
	const { permissions, questions, activeSessionId } = interactions;
	if (permissions.length === 0 && questions.length === 0) return false;
	const matchesUnattributedSession = (requestSessionId: string | undefined) =>
		!activeSessionId || !requestSessionId || requestSessionId === activeSessionId;
	const matchesPrompt = (callID: string | undefined, requestSessionId: string | undefined) =>
		callID ? !toolCallId || callID === toolCallId : matchesUnattributedSession(requestSessionId);
	return (
		permissions.some((request) => matchesPrompt(request.tool?.callID, request.sessionId)) ||
		questions.some((request) => matchesPrompt(request.tool?.callID, request.sessionID))
	);
}

/**
 * Normalizes a tool call's projected status against the prompts actually shown
 * to the user. When `interactions` is `null` (rendered outside a chat
 * transcript's `PendingInteractionsProvider`), the raw status is preserved.
 */
export function resolveToolCallStatus<T extends { readonly type: string } | undefined>(
	status: T,
	toolCallId: string | undefined,
	interactions: VisibleInteractionPrompts | null,
): T | { readonly type: "running" } {
	if (status?.type !== "requires-action" || interactions === null) return status;
	return toolHasVisiblePrompt(toolCallId, interactions) ? status : RUNNING_STATUS;
}
