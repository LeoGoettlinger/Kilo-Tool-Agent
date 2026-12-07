import { definePlugin, type PluginEntry } from "@kilo-desktop/kernel";

import { activateBranchNamer } from "./branch-namer";
import { activateChangesTool } from "./changes-tool";
import { activateClone } from "./clone";
import { activatePullRequests } from "./pull-requests";
import { activateRepository, type RepositoryOptions } from "./repository";
import { activateSessionCleanupRules } from "./session-cleanup";
import { createDefaultGitClient } from "./shared/git-client";
import type { PullRequestSource } from "./shared/pull-request-source";
import { activateWorktreeCleanup } from "./worktree-cleanup";

export interface GitMainOptions extends RepositoryOptions {
	/** Replaces the pull request lookups (tests). */
	readonly pullRequestSource?: PullRequestSource;
	/** The clock pull request snapshots are stamped with (tests). */
	readonly now?: () => number;
}

/**
 * kilo.git in main, composed from areas that meet only through kilo.git's
 * own contracts and the plugins below it: the repository (one git service
 * behind `kilo.git/repository`, the `kilo.work-sessions/vcs` contribution and
 * the `kilo-git` patch protocol), cloning a repository into a new workspace
 * (`kilo.git/clone` and `kilo.git/github-repositories`), the pull request of
 * each work session's directory and the session cleanup rules built on
 * it, the branch namer that renames a new copy's
 * branch once its chat's task is clear, and the agent's `changes_open` tool.
 * The entry makes the one git client the repository and clone areas share.
 * Every area works without kilo.work-sessions and kilo.core, following them
 * as they come and go.
 */
export function createGitMainEntry(options: GitMainOptions = {}): PluginEntry {
	return definePlugin({
		register(sdk) {
			const client = options.createClient?.() ?? createDefaultGitClient(sdk.logger);
			const repository = activateRepository(sdk, { createClient: () => client });
			activateClone(sdk, { client });
			activatePullRequests(sdk, {
				source: options.pullRequestSource ?? repository.pullRequestSource,
				...(options.now ? { now: options.now } : {}),
			});
			activateSessionCleanupRules(sdk);
			activateWorktreeCleanup(sdk, {
				client,
				vcs: repository.vcs,
				...(options.now ? { now: options.now } : {}),
			});
			activateBranchNamer(sdk, { vcs: repository.vcs });
			activateChangesTool(sdk);
		},
	});
}
