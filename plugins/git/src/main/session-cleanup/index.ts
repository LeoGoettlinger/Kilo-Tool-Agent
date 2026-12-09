import type { DomainObjectHandle, PluginSdk } from "@kilo-desktop/kernel";
import {
	SessionCleanupRule,
	Workspaces,
	type WorkSession,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import { PullRequests, type PullRequestsState } from "../../contracts";
import { workSessionPullRequestDirectory } from "../shared/pull-request-source";
import {
	keepUntilLookedUp,
	keepWithPullRequest,
	matchWhenPullRequest,
	workSessionPullRequest,
} from "./rules";

function relevantPullRequestSignature(state: PullRequestsState): string {
	const entries = Object.entries(state.byDirectory)
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([directory, entry]) => [
			directory,
			entry.snapshot.branch,
			entry.snapshot.pullRequest?.state ?? null,
			entry.snapshot.pullRequest?.headBranch ?? null,
			entry.snapshot.pullRequest?.url ?? null,
			entry.snapshot.pullRequest?.mergedAt ?? null,
			entry.snapshot.pullRequest?.closedAt ?? null,
		]);
	return JSON.stringify([state.githubStatus?.status ?? null, entries]);
}

/**
 * kilo.git's `kilo.work-sessions/session-cleanup-rule` contributions, from each
 * work session's pull request (`kilo.git/pull-requests`, its directory: its
 * copy, else its workspace's primary folder):
 *
 * - `pull-request-merged` and `pull-request-closed` match once the pull
 *   request merged or closed after the person last worked in the work session;
 * - `pull-request-keep` keeps work sessions whose pull request is still open
 *   from the inactivity rule;
 * - `pull-request-pending` (active while `pull-request-keep` is on) keeps a
 *   work session whose directory has not been looked up yet.
 *
 * Pull request changes share one subscription and ignore poll ticks where only
 * `updatedAt` advanced. Activated after `kilo.git/pull-requests` is provided.
 */
export function activateSessionCleanupRules(sdk: PluginSdk): void {
	const pullRequests = sdk.domainObjects.get(PullRequests);
	if (!pullRequests) return;

	let workspaces: DomainObjectHandle<typeof Workspaces> | null = null;
	sdk.domainObjects.track(Workspaces, {
		added: (handle) => {
			workspaces = handle;
		},
		removed: () => {
			workspaces = null;
		},
	});
	const directoryOf = (workSession: WorkSession): string | null =>
		workSessionPullRequestDirectory(workSession, workspaces?.getState().workspaces ?? []);
	const pullRequestOf = (workSession: WorkSession) =>
		workSessionPullRequest(pullRequests.getState(), workSession, directoryOf(workSession));

	const listeners = new Set<() => void>();
	let stopPullRequests: (() => void) | null = null;
	let lastSignature = relevantPullRequestSignature(pullRequests.getState());
	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		if (!stopPullRequests) {
			lastSignature = relevantPullRequestSignature(pullRequests.getState());
			stopPullRequests = pullRequests.subscribe((next) => {
				const signature = relevantPullRequestSignature(next);
				if (signature === lastSignature) return;
				lastSignature = signature;
				for (const notify of listeners) notify();
			});
		}
		return () => {
			listeners.delete(listener);
			if (listeners.size === 0 && stopPullRequests) {
				stopPullRequests();
				stopPullRequests = null;
			}
		};
	};

	sdk.extensions.implement(SessionCleanupRule, "pull-request-closed", {
		evaluate: ({ workSession, userActivityAt }) =>
			matchWhenPullRequest("closed", pullRequestOf(workSession), userActivityAt),
		subscribe,
	});
	sdk.extensions.implement(SessionCleanupRule, "pull-request-merged", {
		evaluate: ({ workSession, userActivityAt }) =>
			matchWhenPullRequest("merged", pullRequestOf(workSession), userActivityAt),
		subscribe,
	});
	sdk.extensions.implement(SessionCleanupRule, "pull-request-keep", {
		evaluate: ({ workSession }) => keepWithPullRequest(pullRequestOf(workSession)),
		subscribe,
	});
	sdk.extensions.implement(SessionCleanupRule, "pull-request-pending", {
		evaluate: ({ workSession }) =>
			keepUntilLookedUp(pullRequests.getState(), directoryOf(workSession)),
		subscribe,
	});
}
