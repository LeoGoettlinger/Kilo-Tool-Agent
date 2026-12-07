import { lstat } from "node:fs/promises";

import {
	KernelService,
	KernelSystem,
	mainHost,
	type AnyDomainObject,
	type DomainObjectHandle,
	type DomainObjectProvider,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import { Chats, KiloServer } from "@kilo-desktop/plugin-core/contracts";
import {
	WorkSessions,
	Workspaces,
	type VcsImplementation,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	DEFAULT_WORKTREE_CLEANUP_STATE,
	PullRequests,
	WorktreeCleanup,
	worktreeCleanupStateSchema,
	type PullRequest,
	type WorktreeCleanupPatch,
	type WorktreeCleanupState,
} from "../../contracts";
import { hostPathIdentity } from "../repository/path-identity";
import type { GitClientSlice } from "../shared/git-client";
import { nonInteractiveFetchEnv, resolvePrimaryRemote } from "../shared/remote-fetch";
import {
	evaluateTimeCleanupRules,
	groupWorktreeSessions,
	isGroupSafeForCleanup,
	isPullRequestMergedIntoDefault,
	isWorktreeCleanupEnabled,
	normalizeDirectoryKey,
	type WorktreeSessionGroup,
} from "./rules";

const NAMESPACE = "worktree-cleanup";
const CHECK_INTERVAL_MS = 60 * 60_000;
const DEFAULT_REF_FETCH_TTL_MS = 5 * 60_000;
const DEFAULT_REF_FETCH_TIMEOUT_MS = 20_000;

export interface WorktreeCleanupOptions {
	readonly client: GitClientSlice;
	readonly vcs: Pick<VcsImplementation, "defaultBranch" | "removeCopy">;
	readonly now?: () => number;
	readonly checkIntervalMs?: number;
}

/**
 * Automatic worktree cleanup in main: persists the Settings → Cleanup →
 * Worktrees toggles and day thresholds (`kilo.git/worktree-cleanup`), and runs
 * a serialized background sweep (`kernel/service` `"worktree-cleanup"`) that
 * removes managed git worktrees when one of the enabled rules applies:
 *
 * - **Merged**: the worktree's pull request is merged and its HEAD is included
 *   in the repository's default branch (via `merge-base --is-ancestor`, or an
 *   exact `headSha` + `baseBranch` match for squash/rebase merges).
 * - **Inactive**: every session sharing the worktree has been inactive longer
 *   than `inactiveDays`.
 * - **Archived**: every session sharing the worktree is archived and the latest
 *   archive time is past `archivedDays`.
 * - **Session deleted**: a session is deleted and no other session still uses
 *   its worktree.
 *
 * Safety invariants:
 * - All rules default off; when every rule is off, sweeps do zero disk or git
 *   work.
 * - Sweeps run hourly, on system resume, on settings updates, and only on
 *   narrow state transitions (`WorkSessions.deleted`, newly archived sessions
 *   when `archivedDays === 0`, and pull requests newly entering `"merged"`),
 *   so dirty or skipped worktrees are not re-probed on every session or PR tick.
 * - Never deletes a worktree if any sharing session is pinned or has a busy
 *   chat, if the path is missing or a symlink, if the checked-out branch no
 *   longer matches, or if git reports any uncommitted/untracked/conflicted
 *   files.
 * - Re-checks settings, session state, and git cleanliness immediately before
 *   removal to close races while git probes run.
 * - Always keeps the git branch (`deleteBranch: false`) and the work session
 *   history; disposes the Kilo server instance first (best effort) so open file
 *   handles don't block deletion.
 */
export function activateWorktreeCleanup(sdk: PluginSdk, options: WorktreeCleanupOptions): void {
	const { client, vcs } = options;
	const now = options.now ?? Date.now;
	const checkIntervalMs = options.checkIntervalMs ?? CHECK_INTERVAL_MS;
	const log = sdk.logger;
	const store = mainHost(sdk).storage.kv({
		namespace: NAMESPACE,
		defaults: DEFAULT_WORKTREE_CLEANUP_STATE,
	});
	const fetchedDefaultRefAt = new Map<string, number>();
	const pendingDeleted = new Map<string, { readonly directory: string; readonly branch: string }>();
	const seenMerged = new Map<string, string>();

	function syncMergedPullRequests(
		byDirectory: Readonly<
			Record<string, { readonly snapshot: { readonly pullRequest: PullRequest | null } }>
		>,
	): boolean {
		let hasNewMerge = false;
		const next = new Map<string, string>();
		for (const [directory, entry] of Object.entries(byDirectory)) {
			const pr = entry.snapshot.pullRequest;
			if (pr?.state !== "merged") continue;
			const key = normalizeDirectoryKey(directory);
			const signature = `${pr.url}:${pr.headSha ?? ""}`;
			next.set(key, signature);
			if (seenMerged.get(key) !== signature) hasNewMerge = true;
		}
		seenMerged.clear();
		for (const [key, signature] of next) seenMerged.set(key, signature);
		return hasNewMerge;
	}

	const readState = (): WorktreeCleanupState => {
		const raw = store.snapshot();
		const parsed = worktreeCleanupStateSchema.safeParse({
			...DEFAULT_WORKTREE_CLEANUP_STATE,
			...raw,
		});
		return parsed.success ? parsed.data : DEFAULT_WORKTREE_CLEANUP_STATE;
	};

	let serviceRunning = false;
	let running = false;
	let requested = false;
	let scheduled = false;

	function mergeState(
		current: WorktreeCleanupState,
		patch: WorktreeCleanupPatch,
	): WorktreeCleanupState {
		return worktreeCleanupStateSchema.parse({
			deleteMerged: patch.deleteMerged ?? current.deleteMerged,
			deleteInactive: patch.deleteInactive ?? current.deleteInactive,
			inactiveDays: patch.inactiveDays ?? current.inactiveDays,
			deleteArchived: patch.deleteArchived ?? current.deleteArchived,
			archivedDays: patch.archivedDays ?? current.archivedDays,
			deleteOnSessionDelete: patch.deleteOnSessionDelete ?? current.deleteOnSessionDelete,
		});
	}

	const provider: DomainObjectProvider<typeof WorktreeCleanup> = sdk.domainObjects.provide(
		WorktreeCleanup,
		() => ({
			initialState: readState(),
			methods: {
				update: (patch) => {
					const next = mergeState(readState(), patch);
					store.set(next);
					provider.setState(next);
					if (!next.deleteOnSessionDelete) pendingDeleted.clear();
					requestCheck();
					return next;
				},
				preview: async (patch) => {
					const next = mergeState(provider.state, patch);
					if (!next.deleteMerged && !next.deleteInactive && !next.deleteArchived) {
						return { matchCount: 0 };
					}
					const workSessions = sdk.domainObjects.get(WorkSessions)?.getState().workSessions ?? [];
					const chats = sdk.domainObjects.get(Chats)?.getState().chats ?? {};
					const keyOf = await buildCanonicalLookup(
						workSessions.flatMap((session) => (session.directory ? [session.directory] : [])),
					);
					const groups = groupWorktreeSessions(workSessions, keyOf);
					const pullRequestFor = createPullRequestLookup();
					const at = now();
					let matchCount = 0;
					for (const group of groups) {
						if (!isGroupSafeForCleanup(group, chats)) continue;
						let matches = evaluateTimeCleanupRules(group, next, at) !== null;
						if (!matches && next.deleteMerged) {
							// react-doctor-disable-next-line react-doctor/async-await-in-loop
							const pr = await pullRequestFor(group.directory, group.key);
							matches = pr?.state === "merged" && pr.headBranch === group.branch;
						}
						if (!matches) continue;
						// react-doctor-disable-next-line react-doctor/async-await-in-loop
						if (!(await isDirectoryWithoutSymlink(group.directory))) continue;
						matchCount += 1;
					}
					return { matchCount };
				},
			},
		}),
	);

	function requestCheck(): void {
		if (!serviceRunning) return;
		requested = true;
		if (running || scheduled) return;
		scheduled = true;
		queueMicrotask(() => {
			scheduled = false;
			if (!serviceRunning || running || !requested) return;
			void drain();
		});
	}

	async function drain(): Promise<void> {
		running = true;
		try {
			do {
				requested = false;
				await sweep();
			} while (requested && serviceRunning);
		} catch (error) {
			log.warn("worktree cleanup sweep failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		} finally {
			running = false;
			if (requested && serviceRunning) requestCheck();
		}
	}

	/** Canonicalize a set of paths once per sweep via `hostPathIdentity` (realpath + case folding). */
	async function buildCanonicalLookup(
		directories: Iterable<string>,
	): Promise<(directory: string) => string> {
		const cache = new Map<string, string>();
		const unique = [...new Set(directories)];
		const resolved = await Promise.all(
			unique.map(
				async (directory) =>
					[directory, normalizeDirectoryKey(await hostPathIdentity.canonical(directory))] as const,
			),
		);
		for (const [directory, key] of resolved) cache.set(directory, key);
		return (directory: string) => cache.get(directory) ?? normalizeDirectoryKey(directory);
	}

	function createPullRequestLookup(): (
		directory: string,
		canonicalDirectoryKey: string,
	) => Promise<PullRequest | null> {
		let canonicalByKey: Map<string, PullRequest | null> | null = null;
		let cachedByDirectory:
			| Readonly<
					Record<string, { readonly snapshot: { readonly pullRequest: PullRequest | null } }>
			  >
			| undefined;

		return async (
			directory: string,
			canonicalDirectoryKey: string,
		): Promise<PullRequest | null> => {
			const byDirectory = sdk.domainObjects.get(PullRequests)?.getState().byDirectory;
			if (!byDirectory) return null;
			const direct = byDirectory[directory]?.snapshot.pullRequest;
			if (direct !== undefined) return direct;
			if (canonicalByKey === null || cachedByDirectory !== byDirectory) {
				cachedByDirectory = byDirectory;
				canonicalByKey = new Map();
				const entries = Object.entries(byDirectory);
				if (entries.length > 0) {
					const keyOf = await buildCanonicalLookup(entries.map(([entryDir]) => entryDir));
					for (const [entryDir, entry] of entries) {
						canonicalByKey.set(keyOf(entryDir), entry.snapshot.pullRequest);
					}
				}
			}
			return canonicalByKey.get(canonicalDirectoryKey) ?? null;
		};
	}

	function repoDirectoryFor(group: WorktreeSessionGroup): string {
		const workspaces = sdk.domainObjects.get(Workspaces)?.getState().workspaces ?? [];
		const workspaceId = group.sessions[0]?.workspaceId;
		if (workspaceId) {
			const workspace = workspaces.find((item) => item.id === workspaceId);
			const primary =
				workspace?.folders.find((folder) => folder.isPrimary) ?? workspace?.folders[0];
			if (primary) return primary.path;
		}
		return group.directory;
	}

	async function isDirectoryWithoutSymlink(directory: string): Promise<boolean> {
		try {
			const info = await lstat(directory);
			return info.isDirectory() && !info.isSymbolicLink();
		} catch {
			return false;
		}
	}

	async function hasRef(cwd: string, ref: string): Promise<boolean> {
		const result = await client
			.exec(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], "worktreeCleanupVerifyRef", {
				cwd,
				successExitCodes: new Set([0, 1, 128]),
			})
			.catch(() => null);
		return result !== null && result.exitCode === 0;
	}

	async function refreshRemoteDefaultRef(
		repoDir: string,
		remote: string,
		defaultBranch: string,
	): Promise<void> {
		if (defaultBranch.startsWith("-")) return;
		const canonicalRepo = normalizeDirectoryKey(await hostPathIdentity.canonical(repoDir));
		const cacheKey = `${canonicalRepo}::${remote}::${defaultBranch}`;
		const last = fetchedDefaultRefAt.get(cacheKey);
		const at = now();
		if (last !== undefined && at - last < DEFAULT_REF_FETCH_TTL_MS) return;
		fetchedDefaultRefAt.set(cacheKey, at);
		await client
			.exec(
				[
					"fetch",
					"--quiet",
					"--no-tags",
					"--no-auto-gc",
					"--",
					remote,
					`+refs/heads/${defaultBranch}:refs/remotes/${remote}/${defaultBranch}`,
				],
				"worktreeCleanupFetchDefault",
				{
					cwd: repoDir,
					env: nonInteractiveFetchEnv(),
					signal: AbortSignal.timeout(DEFAULT_REF_FETCH_TIMEOUT_MS),
					successExitCodes: new Set([0, 1, 128]),
				},
			)
			.catch(() => null);
	}

	async function isHeadIntegratedIntoDefault(
		worktreeDir: string,
		repoDir: string,
		defaultBranch: string,
	): Promise<boolean> {
		if (defaultBranch.startsWith("-")) return false;
		const remote = await resolvePrimaryRemote(client, repoDir);
		const remoteRef = remote ? `refs/remotes/${remote}/${defaultBranch}` : null;
		if (remote && remoteRef && (await hasRef(repoDir, remoteRef))) {
			await refreshRemoteDefaultRef(repoDir, remote, defaultBranch);
		}
		const targetRef =
			remoteRef && (await hasRef(worktreeDir, remoteRef))
				? remoteRef
				: (await hasRef(worktreeDir, `refs/heads/${defaultBranch}`))
					? `refs/heads/${defaultBranch}`
					: null;
		if (!targetRef) return false;
		const result = await client
			.exec(["merge-base", "--is-ancestor", "HEAD", targetRef], "worktreeCleanupIsAncestor", {
				cwd: worktreeDir,
				successExitCodes: new Set([0, 1, 128]),
			})
			.catch(() => null);
		return result !== null && result.exitCode === 0;
	}

	/**
	 * Verifies that `directory` is a real (non-symlink) directory on `branch`
	 * with a clean working tree (and optional matching tip SHA). Returns the
	 * current tip SHA (or `null` for an unborn branch) when safe, else `undefined`.
	 */
	async function verifyCleanWorktree(
		directory: string,
		branch: string,
		expectedHeadSha?: string | null,
	): Promise<string | null | undefined> {
		if (!(await isDirectoryWithoutSymlink(directory))) return undefined;
		const status = await client.status({ cwd: directory }).catch(() => null);
		if (!status || !status.exists) return undefined;
		if (status.currentBranch !== branch) return undefined;
		const headSha = status.currentTip ?? null;
		if (expectedHeadSha !== undefined && headSha !== expectedHeadSha) return undefined;
		if (status.workingDirectory.files.length > 0 || status.doConflictedFilesExist) {
			return undefined;
		}
		return headSha;
	}

	async function checkGroupReason(
		group: WorktreeSessionGroup,
		state: WorktreeCleanupState,
		at: number,
		getDefaultBranch: (repoDir: string) => Promise<string | null>,
		pullRequestFor: (
			directory: string,
			canonicalDirectoryKey: string,
		) => Promise<PullRequest | null>,
	): Promise<{ reason: string; headSha: string | null } | null> {
		const timeDecision = evaluateTimeCleanupRules(group, state, at);
		const pullRequest =
			timeDecision === null && state.deleteMerged
				? await pullRequestFor(group.directory, group.key)
				: null;
		const mergedCandidate =
			timeDecision === null &&
			state.deleteMerged &&
			pullRequest?.state === "merged" &&
			pullRequest.headBranch === group.branch;
		if (timeDecision === null && !mergedCandidate) return null;

		const headSha = await verifyCleanWorktree(group.directory, group.branch!);
		if (headSha === undefined) return null;

		if (timeDecision !== null) {
			return { reason: timeDecision.reason, headSha };
		}

		const repoDir = repoDirectoryFor(group);
		const defaultBranch = await getDefaultBranch(repoDir);
		const candidate = { branch: group.branch!, defaultBranch, headSha, integrated: false };
		const merged =
			isPullRequestMergedIntoDefault(pullRequest, candidate) ||
			(defaultBranch !== null &&
				isPullRequestMergedIntoDefault(pullRequest, {
					...candidate,
					integrated: await isHeadIntegratedIntoDefault(group.directory, repoDir, defaultBranch),
				}));
		if (!merged) return null;
		return { reason: `merged:${pullRequest!.url}`, headSha };
	}

	/** Final TOCTOU check immediately before removing the worktree from disk. */
	async function stillSafeToDelete(
		group: WorktreeSessionGroup,
		expectedHeadSha: string | null,
		reason: string,
	): Promise<boolean> {
		const state = provider.state;
		if (!isWorktreeCleanupEnabled(state)) return false;
		const workSessions = sdk.domainObjects.get(WorkSessions)?.getState().workSessions ?? [];
		const chats = sdk.domainObjects.get(Chats)?.getState().chats ?? {};
		const keyOf = await buildCanonicalLookup(
			workSessions.flatMap((session) => (session.directory ? [session.directory] : [])),
		);
		const latestGroup = groupWorktreeSessions(workSessions, keyOf).find(
			(candidate) => candidate.key === group.key,
		);
		if (!latestGroup || latestGroup.branch !== group.branch) return false;
		if (!isGroupSafeForCleanup(latestGroup, chats)) return false;

		if (reason.startsWith("merged:")) {
			if (!state.deleteMerged) return false;
		} else {
			if (evaluateTimeCleanupRules(latestGroup, state, now()) === null) return false;
		}

		return (
			(await verifyCleanWorktree(group.directory, group.branch!, expectedHeadSha)) !== undefined
		);
	}

	async function removeManagedWorktree(
		directory: string,
		branch: string,
		reason: string,
	): Promise<void> {
		try {
			await sdk.domainObjects
				.get(KiloServer)
				?.methods.disposeInstance({ directory })
				.catch(() => undefined);
			await vcs.removeCopy({ directory, deleteBranch: false });
			log.info("Removed worktree automatically", { directory, branch, reason });
		} catch (error) {
			log.warn("Could not remove worktree automatically", {
				directory,
				branch,
				reason,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	async function sweepDeletedSession(entry: {
		readonly directory: string;
		readonly branch: string;
	}): Promise<void> {
		const { directory, branch } = entry;
		const targetKey = normalizeDirectoryKey(await hostPathIdentity.canonical(directory));
		const hasRemainingOwner = async (): Promise<boolean> => {
			const sessions = sdk.domainObjects.get(WorkSessions)?.getState().workSessions ?? [];
			const dirs = sessions.flatMap((session) => (session.directory ? [session.directory] : []));
			if (dirs.length === 0) return false;
			const keyOf = await buildCanonicalLookup(dirs);
			return dirs.some((dir) => keyOf(dir) === targetKey);
		};
		if (await hasRemainingOwner()) return;
		const headSha = await verifyCleanWorktree(directory, branch);
		if (headSha === undefined) return;
		// Re-verify settings and ownership after git status before removing.
		if (!provider.state.deleteOnSessionDelete || (await hasRemainingOwner())) return;
		await removeManagedWorktree(directory, branch, "session-deleted");
	}

	async function sweepDeletedSessions(): Promise<void> {
		if (!provider.state.deleteOnSessionDelete || pendingDeleted.size === 0) {
			pendingDeleted.clear();
			return;
		}
		const entries = [...pendingDeleted.values()];
		pendingDeleted.clear();
		for (const entry of entries) {
			if (!serviceRunning || !provider.state.deleteOnSessionDelete) return;
			// Serialize worktree checks and removals so concurrent `git worktree remove`
			// calls do not contend on the parent repo's `.git/worktrees` locks.
			// react-doctor-disable-next-line react-doctor/async-await-in-loop
			await sweepDeletedSession(entry);
		}
	}

	async function sweepGroup(
		group: WorktreeSessionGroup,
		state: WorktreeCleanupState,
		at: number,
		getDefaultBranch: (repoDir: string) => Promise<string | null>,
		pullRequestFor: (
			directory: string,
			canonicalDirectoryKey: string,
		) => Promise<PullRequest | null>,
	): Promise<void> {
		const decision = await checkGroupReason(group, state, at, getDefaultBranch, pullRequestFor);
		if (!decision) return;
		if (!(await stillSafeToDelete(group, decision.headSha, decision.reason))) return;
		await removeManagedWorktree(group.directory, group.branch!, decision.reason);
	}

	async function sweep(): Promise<void> {
		const state = provider.state;
		if (!isWorktreeCleanupEnabled(state)) {
			pendingDeleted.clear();
			return;
		}
		const at = now();

		await sweepDeletedSessions();
		if (!state.deleteMerged && !state.deleteInactive && !state.deleteArchived) return;

		const workSessions = sdk.domainObjects.get(WorkSessions)?.getState().workSessions ?? [];
		const chats = sdk.domainObjects.get(Chats)?.getState().chats ?? {};
		const keyOf = await buildCanonicalLookup(
			workSessions.flatMap((session) => (session.directory ? [session.directory] : [])),
		);
		const groups = groupWorktreeSessions(workSessions, keyOf);
		const pullRequestFor = createPullRequestLookup();
		const defaultBranchCache = new Map<string, string | null>();
		const getDefaultBranch = async (repoDir: string): Promise<string | null> => {
			const repoKey = normalizeDirectoryKey(await hostPathIdentity.canonical(repoDir));
			if (defaultBranchCache.has(repoKey)) return defaultBranchCache.get(repoKey) ?? null;
			const branch = await vcs.defaultBranch(repoDir).catch(() => null);
			defaultBranchCache.set(repoKey, branch);
			return branch;
		};

		for (const group of groups) {
			if (!serviceRunning) return;
			if (!isGroupSafeForCleanup(group, chats)) continue;
			// react-doctor-disable-next-line react-doctor/async-await-in-loop
			await sweepGroup(group, state, at, getDefaultBranch, pullRequestFor);
		}
	}

	const stops: (() => void)[] = [];

	sdk.extensions.implement(KernelService, "worktree-cleanup", {
		start() {
			serviceRunning = true;
			const track = <T extends AnyDomainObject>(
				object: T,
				subscribe: (handle: DomainObjectHandle<T>) => () => void,
			) => {
				let unsubscribe: (() => void) | undefined;
				stops.push(
					sdk.domainObjects.track(object, {
						added: (handle) => {
							unsubscribe?.();
							unsubscribe = subscribe(handle);
							requestCheck();
						},
						removed: () => {
							unsubscribe?.();
							unsubscribe = undefined;
						},
					}),
				);
				stops.push(() => unsubscribe?.());
			};

			track(WorkSessions, (handle) => {
				const stopUpdated = handle.on("updated", ({ before, after }) => {
					if (
						provider.state.deleteArchived &&
						provider.state.archivedDays === 0 &&
						!before.archived &&
						after.archived
					) {
						requestCheck();
					}
				});
				const stopDeleted = handle.on("deleted", ({ workSession, removeCopy, keepCopy }) => {
					if (removeCopy || keepCopy || !provider.state.deleteOnSessionDelete) return;
					if (!workSession.directory || !workSession.branch) return;
					pendingDeleted.set(normalizeDirectoryKey(workSession.directory), {
						directory: workSession.directory,
						branch: workSession.branch,
					});
					requestCheck();
				});
				return () => {
					stopUpdated();
					stopDeleted();
				};
			});
			track(PullRequests, (handle) => {
				syncMergedPullRequests(handle.getState().byDirectory);
				const stopSubscribe = handle.subscribe((state) => {
					if (syncMergedPullRequests(state.byDirectory) && provider.state.deleteMerged) {
						requestCheck();
					}
				});
				return () => {
					stopSubscribe();
					seenMerged.clear();
				};
			});
			track(KernelSystem, (handle) => handle.on("resume", requestCheck));

			const timer = setInterval(() => requestCheck(), checkIntervalMs);
			timer.unref?.();
			stops.push(() => clearInterval(timer));
			requestCheck();
		},
		stop() {
			serviceRunning = false;
			seenMerged.clear();
			for (const stop of stops.splice(0)) stop();
		},
	});
}
