import type { WorkSession, Workspace } from "@kilo-desktop/plugin-work-sessions/contracts";

import type { PullRequestSnapshot } from "../../contracts";

/** Pull request lookups for checkouts: the repository area's git service, or a test's stand-in. */
export interface PullRequestSource {
	snapshot(directory: string): Promise<PullRequestSnapshot>;
	/** At most `MAX_BATCHED_DIRECTORIES`; a null snapshot was not answered. */
	snapshots(
		directories: readonly string[],
	): Promise<readonly { directory: string; snapshot: PullRequestSnapshot | null }[]>;
}

/** Pre-indexed map of workspace id → primary folder path for batch session-directory lookups. */
export function primaryFolderByWorkspace(
	workspaces: readonly Workspace[],
): Map<string, string | undefined> {
	return new Map(
		workspaces.map((workspace) => [
			workspace.id,
			workspace.folders.find((folder) => folder.isPrimary)?.path,
		]),
	);
}

/**
 * Directory whose checkout holds `workSession`'s pull request: its own copy,
 * else its workspace's primary folder. Workspace-less sessions return `null`
 * so `PullRequests` polling and `pull-request-pending` always agree.
 */
export function workSessionPullRequestDirectory(
	workSession: Pick<WorkSession, "workspaceId" | "directory">,
	workspaces: readonly Workspace[],
	primaryFolders?: ReadonlyMap<string, string | undefined>,
): string | null {
	if (!workSession.workspaceId) return null;
	if (workSession.directory) return workSession.directory;
	if (primaryFolders) {
		return primaryFolders.get(workSession.workspaceId) ?? null;
	}
	const workspace = workspaces.find((candidate) => candidate.id === workSession.workspaceId);
	return workspace?.folders.find((folder) => folder.isPrimary)?.path ?? null;
}
