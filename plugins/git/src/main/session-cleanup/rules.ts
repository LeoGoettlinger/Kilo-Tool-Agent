import type {
	SessionCleanupVerdict,
	WorkSession,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import type { PullRequest, PullRequestsState } from "../../contracts";

/**
 * The work session's pull request: the one its directory's checkout has.
 * A work session on a branch of its own (a copy) takes it only for that
 * branch. Work sessions in the workspace's checkout (no branch of their
 * own) all take whatever pull request the checkout's branch has, so they
 * share it. Lookups already prefer an open pull request and never attribute
 * a closed one on the default branch.
 */
export function workSessionPullRequest(
	state: PullRequestsState,
	workSession: WorkSession,
	directory: string | null,
): PullRequest | null {
	if (!directory) return null;
	const pullRequest = state.byDirectory[directory]?.snapshot.pullRequest ?? null;
	if (!pullRequest || !workSession.branch) return pullRequest;
	return pullRequest.headBranch === workSession.branch ? pullRequest : null;
}

/** When the pull request merged (or closed, for `closed`), in ms; null when unknown. */
function endedAt(pullRequest: PullRequest, ended: "closed" | "merged"): number | null {
	const value = ended === "merged" ? pullRequest.mergedAt : pullRequest.closedAt;
	const at = Date.parse(value ?? "");
	return Number.isNaN(at) ? null : at;
}

/**
 * Matches a work session whose pull request ended in `ended` after the
 * person last worked in it (its last turn they started, else its creation):
 * a pull request that ended before, or before the work session existed,
 * records finished work rather than an outcome the work session waits for.
 */
export function matchWhenPullRequest(
	ended: "closed" | "merged",
	pullRequest: PullRequest | null,
	userActivityAt: number,
): SessionCleanupVerdict {
	if (pullRequest?.state !== ended) return null;
	const at = endedAt(pullRequest, ended);
	if (at === null || at < userActivityAt) return null;
	return { verdict: "match", reason: `pull-request:${pullRequest.url}:${ended}` };
}

/**
 * Keeps a work session whose pull request is still open (or a draft) from
 * the inactivity rule. A merged or closed one keeps nothing, since any `keep`
 * outweighs every `match` and the pull request rules must still apply.
 */
export function keepWithPullRequest(pullRequest: PullRequest | null): SessionCleanupVerdict {
	return pullRequest?.state === "open" ? { verdict: "keep" } : null;
}

/**
 * Keeps a work session whose directory has not been looked up yet while
 * lookups can still succeed, so a pull request not yet known is never taken
 * for none. Without a usable GitHub CLI there is nothing to wait for.
 */
export function keepUntilLookedUp(
	state: PullRequestsState,
	directory: string | null,
): SessionCleanupVerdict {
	if (!directory || state.byDirectory[directory]) return null;
	const status = state.githubStatus?.status;
	return status === undefined || status === "ready" ? { verdict: "keep" } : null;
}
