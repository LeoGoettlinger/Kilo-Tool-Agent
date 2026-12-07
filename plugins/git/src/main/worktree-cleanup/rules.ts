import path from "node:path";

import type { ChatSummary } from "@kilo-desktop/plugin-core/contracts";
import type { WorkSession } from "@kilo-desktop/plugin-work-sessions/contracts";

import type { PullRequest, WorktreeCleanupState } from "../../contracts";

export const DAY_MS = 24 * 60 * 60 * 1000;

/** A worktree directory and every work session currently pointing at it. */
export interface WorktreeSessionGroup {
	/** Normalized key used to group sessions pointing at the same worktree. */
	readonly key: string;
	/** Representative worktree path from the sessions. */
	readonly directory: string;
	/** Branch shared by every session in the group, or null when sessions disagree. */
	readonly branch: string | null;
	readonly sessions: readonly WorkSession[];
}

export interface WorktreeCleanupDecision {
	readonly reason: string;
}

export function isWorktreeCleanupEnabled(state: WorktreeCleanupState): boolean {
	return (
		state.deleteMerged ||
		state.deleteInactive ||
		state.deleteArchived ||
		state.deleteOnSessionDelete
	);
}

/** True while a chat is running or waiting on the person for a permission or question. */
export function isChatBusy(chat: ChatSummary | undefined): boolean {
	if (!chat) return false;
	return (
		chat.activity.status !== "idle" ||
		chat.activity.pendingPermissionIds.length > 0 ||
		chat.activity.pendingQuestionIds.length > 0
	);
}

/**
 * Lexical directory key, folding case on Windows and macOS to match
 * `createPathIdentity`. Callers with filesystem access canonicalize via
 * `hostPathIdentity.canonical` first so symlinked ancestors and Windows short
 * names collapse to the same key.
 */
export function normalizeDirectoryKey(
	directory: string,
	platform: NodeJS.Platform = process.platform,
): string {
	const api = platform === "win32" ? path.win32 : path.posix;
	const resolved = api.resolve(directory);
	return platform === "win32" || platform === "darwin" ? resolved.toLowerCase() : resolved;
}

/**
 * Groups work sessions by worktree directory.
 *
 * Sessions without a `branch` (such as adopted CLI chats) are included when
 * they share a directory with a managed worktree session and set `branch: null`
 * on the group so cleanup refuses to remove a checkout they still use.
 */
export function groupWorktreeSessions(
	workSessions: readonly WorkSession[],
	platformOrKeyOf: NodeJS.Platform | ((directory: string) => string) = process.platform,
): WorktreeSessionGroup[] {
	const keyOf =
		typeof platformOrKeyOf === "function"
			? platformOrKeyOf
			: (directory: string) => normalizeDirectoryKey(directory, platformOrKeyOf);
	const byKey = new Map<string, WorkSession[]>();
	for (const session of workSessions) {
		if (!session.directory) continue;
		const key = keyOf(session.directory);
		const existing = byKey.get(key);
		if (existing) existing.push(session);
		else byKey.set(key, [session]);
	}
	const groups: WorktreeSessionGroup[] = [];
	for (const [key, sessions] of byKey) {
		const firstWithBranch = sessions.find((session) => session.branch !== null);
		if (!firstWithBranch) continue;
		const branch = sessions.every((session) => session.branch === firstWithBranch.branch)
			? firstWithBranch.branch
			: null;
		groups.push({ key, directory: firstWithBranch.directory!, branch, sessions });
	}
	return groups;
}

/** True when every session sharing the worktree is eligible to be cleaned up (unpinned, idle, agreed branch). */
export function isGroupSafeForCleanup(
	group: WorktreeSessionGroup,
	chats: Readonly<Record<string, ChatSummary>>,
): boolean {
	if (group.sessions.length === 0 || group.branch === null) return false;
	return group.sessions.every(
		(session) => !session.pinned && !session.chatIds.some((chatId) => isChatBusy(chats[chatId])),
	);
}

/**
 * Last time anyone worked in any session sharing this worktree.
 * Uses the latest `createdAt` / `updatedAt` across all sessions in the group.
 */
export function groupLastActivityAt(group: WorktreeSessionGroup): number {
	return Math.max(
		...group.sessions.map((session) => Math.max(session.createdAt, session.updatedAt)),
	);
}

/**
 * Latest archive timestamp across an all-archived group, falling back to
 * `updatedAt` for origin-imported sessions with `archiveChangedAt === 0`.
 */
export function groupArchivedAt(group: WorktreeSessionGroup): number | null {
	if (!group.sessions.every((session) => session.archived)) return null;
	return Math.max(
		...group.sessions.map((session) =>
			session.archiveChangedAt > 0 ? session.archiveChangedAt : session.updatedAt,
		),
	);
}

/**
 * Pure time-based rules (`deleteArchived` and `deleteInactive`). Evaluated before
 * spawning git for merge-base checks so obviously-eligible groups avoid unnecessary
 * network/ref probes, and obviously-ineligible groups skip git completely.
 */
export function evaluateTimeCleanupRules(
	group: WorktreeSessionGroup,
	state: WorktreeCleanupState,
	now: number,
): WorktreeCleanupDecision | null {
	if (state.deleteArchived) {
		const archivedAt = groupArchivedAt(group);
		if (archivedAt !== null) {
			const elapsed = now - archivedAt;
			const threshold = state.archivedDays * DAY_MS;
			if (state.archivedDays === 0 ? elapsed >= 0 : elapsed > threshold) {
				return { reason: `archived:${state.archivedDays}d` };
			}
		}
	}
	if (state.deleteInactive) {
		const lastActivityAt = groupLastActivityAt(group);
		if (now - lastActivityAt > state.inactiveDays * DAY_MS) {
			return { reason: `inactive:${state.inactiveDays}d` };
		}
	}
	return null;
}

/**
 * True when a worktree's pull request is merged and its commits are included in
 * the default branch. Squash and rebase merges rewrite commit SHAs, so they are
 * accepted only when the merged pull request targets the default branch and
 * names this worktree's exact current head commit.
 */
export function isPullRequestMergedIntoDefault(
	pullRequest: PullRequest | null,
	worktree: {
		readonly branch: string;
		readonly defaultBranch: string | null;
		readonly headSha: string | null;
		readonly integrated: boolean;
	},
): boolean {
	if (pullRequest?.state !== "merged") return false;
	if (pullRequest.headBranch !== worktree.branch) return false;
	if (worktree.integrated) return true;
	return (
		worktree.defaultBranch !== null &&
		worktree.headSha !== null &&
		pullRequest.baseBranch === worktree.defaultBranch &&
		pullRequest.headSha === worktree.headSha
	);
}
