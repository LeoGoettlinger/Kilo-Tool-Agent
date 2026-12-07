import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { definePlugin } from "@kilo-desktop/kernel";
import { AppFileStatusKind, type IStatusResult } from "@kilo-desktop/git-client";
import {
	SESSION_CLEANUP_FLAG,
	WorkSessions,
	type VcsImplementation,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	DEFAULT_WORKTREE_CLEANUP_STATE,
	PullRequests,
	WorktreeCleanup,
	type PullRequest,
	type PullRequestSnapshot,
} from "../../contracts";
import { activatePullRequests } from "../pull-requests";
import type { GitClientSlice } from "../shared/git-client";
import type { PullRequestSource } from "../shared/pull-request-source";
import { bootGitMain, chat, stopGitMains, workSession } from "../test-boot";
import { activateWorktreeCleanup } from ".";
import { DAY_MS } from "./rules";

const WAIT = { timeout: 5_000 };
const HEAD_SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_SHA = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const NOW = Date.parse("2026-12-15T12:00:00Z");

const tempDirs: string[] = [];

afterEach(async () => {
	vi.useRealTimers();
	await stopGitMains();
	while (tempDirs.length > 0) {
		await rm(tempDirs.pop()!, { recursive: true, force: true });
	}
});

async function makeTempDir(prefix = "kilo-wt-cleanup-"): Promise<string> {
	const dir = await mkdtemp(path.join(tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

function cleanStatus(branch = "kilo/fix", currentTip = HEAD_SHA): IStatusResult {
	return {
		currentBranch: branch,
		currentTip,
		exists: true,
		workingDirectory: { files: [] },
		doConflictedFilesExist: false,
	};
}

function dirtyStatus(branch = "kilo/fix"): IStatusResult {
	return {
		...cleanStatus(branch),
		workingDirectory: {
			files: [{ path: "src/app.ts", status: { kind: AppFileStatusKind.Modified } }],
		},
	};
}

function makeClient(overrides: {
	status?: (cwd: string) => IStatusResult | null;
	isAncestor?: boolean;
	hasRef?: boolean;
	remotes?: string[];
}): {
	client: GitClientSlice;
	statusCalls: string[];
	execCalls: string[][];
	execOptions: (Record<string, unknown> | undefined)[];
} {
	const statusCalls: string[] = [];
	const execCalls: string[][] = [];
	const execOptions: (Record<string, unknown> | undefined)[] = [];
	const client = {
		remotes: vi.fn(async () => overrides.remotes ?? ["origin"]),
		status: vi.fn(async ({ cwd }: { cwd?: string } = {}) => {
			statusCalls.push(cwd ?? "");
			return overrides.status ? overrides.status(cwd ?? "") : cleanStatus();
		}),
		exec: vi.fn(async (args: string[], _name?: string, opts?: Record<string, unknown>) => {
			execCalls.push(args);
			execOptions.push(opts);
			if (args[0] === "rev-parse") {
				return { stdout: "", stderr: "", exitCode: overrides.hasRef === false ? 1 : 0 };
			}
			if (args[0] === "fetch") {
				return { stdout: "", stderr: "", exitCode: 0 };
			}
			if (args[0] === "merge-base") {
				return { stdout: "", stderr: "", exitCode: overrides.isAncestor ? 0 : 1 };
			}
			return { stdout: "", stderr: "", exitCode: 0 };
		}),
	} as unknown as GitClientSlice;
	return { client, statusCalls, execCalls, execOptions };
}

function makeVcs(defaultBranch = "main"): {
	vcs: Pick<VcsImplementation, "defaultBranch" | "removeCopy">;
	removed: { directory: string; deleteBranch?: boolean }[];
} {
	const removed: { directory: string; deleteBranch?: boolean }[] = [];
	const vcs: Pick<VcsImplementation, "defaultBranch" | "removeCopy"> = {
		removeCopy: async (input) => {
			removed.push(input);
		},
		defaultBranch: async () => defaultBranch,
	};
	return { vcs, removed };
}

class StaticPullRequestSource implements PullRequestSource {
	readonly #byDir: Record<string, PullRequest | null>;
	constructor(byDir: Record<string, PullRequest | null>) {
		this.#byDir = { ...byDir };
	}
	set(directory: string, pullRequest: PullRequest | null): void {
		this.#byDir[directory] = pullRequest;
	}
	#snapshot(directory: string): PullRequestSnapshot {
		const pullRequest = this.#byDir[directory] ?? null;
		return {
			identity: null,
			branch: pullRequest?.headBranch ?? "kilo/fix",
			repository: "acme/app",
			parentRepository: null,
			pullRequest,
			githubStatus: "ready",
		};
	}
	async snapshot(directory: string) {
		return this.#snapshot(directory);
	}
	async snapshots(directories: readonly string[]) {
		return directories.map((directory) => ({ directory, snapshot: this.#snapshot(directory) }));
	}
}

describe("kilo.git worktree cleanup", () => {
	it("defaults every rule off with 7 days and does no git work while disabled", async () => {
		const worktreeDir = await makeTempDir();
		const { client, statusCalls } = makeClient({});
		const { vcs, removed } = makeVcs();
		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("s1", {
						directory: worktreeDir,
						branch: "kilo/fix",
						archived: true,
						archiveChangedAt: NOW - 30 * DAY_MS,
						updatedAt: NOW - 30 * DAY_MS,
					}),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		expect(cleanup.getState()).toEqual(DEFAULT_WORKTREE_CLEANUP_STATE);
		expect(statusCalls).toEqual([]);
		expect(removed).toEqual([]);
	});

	it("deletes inactive worktrees once enabled and skips dirty or pinned ones", async () => {
		const staleDir = await makeTempDir();
		const dirtyDir = await makeTempDir();
		const pinnedDir = await makeTempDir();
		const { client } = makeClient({
			status: (cwd) => (cwd === dirtyDir ? dirtyStatus() : cleanStatus()),
		});
		const { vcs, removed } = makeVcs();

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("stale", {
						directory: staleDir,
						branch: "kilo/fix",
						updatedAt: NOW - 10 * DAY_MS,
					}),
					workSession("dirty", {
						directory: dirtyDir,
						branch: "kilo/fix",
						updatedAt: NOW - 10 * DAY_MS,
					}),
					workSession("pinned", {
						directory: pinnedDir,
						branch: "kilo/fix",
						pinned: true,
						updatedAt: NOW - 10 * DAY_MS,
					}),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await cleanup.methods.update({ deleteInactive: true, inactiveDays: 7 });

		await vi.waitFor(
			() => expect(removed).toEqual([{ directory: staleDir, deleteBranch: false }]),
			WAIT,
		);
	});

	it("deletes archived sessions' worktrees after archivedDays while keeping live or busy ones", async () => {
		const archivedDir = await makeTempDir();
		const busyDir = await makeTempDir();
		const { client } = makeClient({});
		const { vcs, removed } = makeVcs();

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: {
				chats: [
					chat("c_busy", busyDir, {
						activity: { status: "busy", pendingPermissionIds: [], pendingQuestionIds: [] },
					}),
				],
			},
			workSessions: {
				workSessions: [
					workSession("archived", {
						directory: archivedDir,
						branch: "kilo/fix",
						archived: true,
						archiveChangedAt: NOW - 4 * DAY_MS,
						updatedAt: NOW - 4 * DAY_MS,
					}),
					workSession("busy", {
						directory: busyDir,
						branch: "kilo/fix",
						archived: true,
						archiveChangedAt: NOW - 10 * DAY_MS,
						chatIds: ["c_busy"],
					}),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await cleanup.methods.update({ deleteArchived: true, archivedDays: 3 });

		await vi.waitFor(
			() => expect(removed).toEqual([{ directory: archivedDir, deleteBranch: false }]),
			WAIT,
		);
	});

	it("deletes merged worktrees when PR is merged and head matches (squash merge), and skips when new commits exist", async () => {
		const squashMergedDir = await makeTempDir();
		const extraCommitDir = await makeTempDir();
		const { client } = makeClient({
			isAncestor: false,
			status: (cwd) =>
				cwd === extraCommitDir
					? cleanStatus("kilo/extra", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
					: cleanStatus("kilo/merged", HEAD_SHA),
		});
		const { vcs, removed } = makeVcs("main");
		const source = new StaticPullRequestSource({
			[squashMergedDir]: {
				number: 10,
				url: "https://github.com/acme/app/pull/10",
				title: "Merged PR",
				baseBranch: "main",
				headBranch: "kilo/merged",
				state: "merged",
				isDraft: false,
				headSha: HEAD_SHA,
			},
			[extraCommitDir]: {
				number: 11,
				url: "https://github.com/acme/app/pull/11",
				title: "Merged PR with follow-up commit",
				baseBranch: "main",
				headBranch: "kilo/extra",
				state: "merged",
				isDraft: false,
				headSha: HEAD_SHA,
			},
		});

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activatePullRequests(sdk, { source, now: () => NOW });
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("merged", {
						directory: squashMergedDir,
						branch: "kilo/merged",
						updatedAt: NOW,
					}),
					workSession("extra", {
						directory: extraCommitDir,
						branch: "kilo/extra",
						updatedAt: NOW,
					}),
				],
			},
		});

		const pullRequests = host.kernel.kernelSdk.domainObjects.get(PullRequests)!;
		await pullRequests.methods.setActive({ windowId: "main", directories: [], visible: true });
		await vi.waitFor(
			() =>
				expect(
					pullRequests.getState().byDirectory[squashMergedDir]?.snapshot.pullRequest?.state,
				).toBe("merged"),
			WAIT,
		);

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await cleanup.methods.update({ deleteMerged: true });

		await vi.waitFor(
			() => expect(removed).toEqual([{ directory: squashMergedDir, deleteBranch: false }]),
			WAIT,
		);
	});

	it("deletes a session's worktree on session delete when enabled, skipping shared or dirty worktrees", async () => {
		const soloDir = await makeTempDir();
		const sharedDir = await makeTempDir();
		const dirtyDir = await makeTempDir();
		const { client } = makeClient({
			status: (cwd) => (cwd === dirtyDir ? dirtyStatus() : cleanStatus()),
		});
		const { vcs, removed } = makeVcs();

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("solo", { directory: soloDir, branch: "kilo/fix", updatedAt: NOW }),
					workSession("shared1", { directory: sharedDir, branch: "kilo/fix", updatedAt: NOW }),
					workSession("shared2", { directory: sharedDir, branch: "kilo/fix", updatedAt: NOW }),
					workSession("dirty", { directory: dirtyDir, branch: "kilo/fix", updatedAt: NOW }),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		const sessions = host.kernel.kernelSdk.domainObjects.get(WorkSessions)!;
		await cleanup.methods.update({ deleteOnSessionDelete: true });

		await sessions.methods.remove({ id: "shared1" });
		await sessions.methods.remove({ id: "dirty" });
		await sessions.methods.remove({ id: "solo" });

		await vi.waitFor(
			() => expect(removed).toEqual([{ directory: soloDir, deleteBranch: false }]),
			WAIT,
		);
	});

	it("runs the periodic sweep hourly rather than every minute", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
		const staleDir = await makeTempDir();
		let currentNow = NOW;
		const { client, statusCalls } = makeClient({});
		const { vcs, removed } = makeVcs();

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => currentNow });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("stale", {
						directory: staleDir,
						branch: "kilo/fix",
						updatedAt: NOW,
					}),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await cleanup.methods.update({ deleteInactive: true, inactiveDays: 7 });

		currentNow = NOW + 8 * DAY_MS;
		await vi.advanceTimersByTimeAsync(59 * 60_000);
		expect(statusCalls).toEqual([]);
		expect(removed).toEqual([]);

		await vi.advanceTimersByTimeAsync(60_000);
		vi.useRealTimers();
		await vi.waitFor(
			() => expect(removed).toEqual([{ directory: staleDir, deleteBranch: false }]),
			WAIT,
		);
	});

	it("ignores unrelated session updates and unchanged merged PR refreshes, but reacts to new merges and immediate archives", async () => {
		const dirtyDir = await makeTempDir();
		const openPrDir = await makeTempDir();
		const archiveNowDir = await makeTempDir();
		const { client, statusCalls } = makeClient({
			status: (cwd) =>
				cwd === dirtyDir
					? dirtyStatus("kilo/dirty")
					: cwd === openPrDir
						? cleanStatus("kilo/open", HEAD_SHA)
						: cleanStatus("kilo/archive", HEAD_SHA),
		});
		const { vcs, removed } = makeVcs("main");
		const source = new StaticPullRequestSource({
			[dirtyDir]: {
				number: 20,
				url: "https://github.com/acme/app/pull/20",
				title: "Already merged dirty PR",
				baseBranch: "main",
				headBranch: "kilo/dirty",
				state: "merged",
				isDraft: false,
				headSha: HEAD_SHA,
			},
			[openPrDir]: {
				number: 21,
				url: "https://github.com/acme/app/pull/21",
				title: "Open PR",
				baseBranch: "main",
				headBranch: "kilo/open",
				state: "open",
				isDraft: false,
				headSha: HEAD_SHA,
			},
		});

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activatePullRequests(sdk, { source, now: () => NOW });
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("dirty", { directory: dirtyDir, branch: "kilo/dirty", updatedAt: NOW }),
					workSession("open", { directory: openPrDir, branch: "kilo/open", updatedAt: NOW }),
					workSession("archive", {
						directory: archiveNowDir,
						branch: "kilo/archive",
						updatedAt: NOW,
					}),
				],
			},
		});

		const pullRequests = host.kernel.kernelSdk.domainObjects.get(PullRequests)!;
		await pullRequests.methods.setActive({ windowId: "main", directories: [], visible: true });
		await vi.waitFor(
			() =>
				expect(pullRequests.getState().byDirectory[dirtyDir]?.snapshot.pullRequest?.state).toBe(
					"merged",
				),
			WAIT,
		);

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await cleanup.methods.update({ deleteMerged: true, deleteArchived: true, archivedDays: 0 });
		await vi.waitFor(() => expect(statusCalls).toEqual([dirtyDir]), WAIT);

		statusCalls.length = 0;

		// Unrelated session update and refreshing an already-merged or still-open PR
		// should not trigger any sweep.
		host.workSessions!.update("dirty", { title: "Renamed" });
		await pullRequests.methods.refresh({ directory: dirtyDir });
		await pullRequests.methods.refresh({ directory: openPrDir });

		// Transitioning a PR from open -> merged should trigger one sweep and clean it up.
		source.set(openPrDir, {
			number: 21,
			url: "https://github.com/acme/app/pull/21",
			title: "Open PR",
			baseBranch: "main",
			headBranch: "kilo/open",
			state: "merged",
			isDraft: false,
			headSha: HEAD_SHA,
		});
		await pullRequests.methods.refresh({ directory: openPrDir });
		await vi.waitFor(
			() => expect(removed).toContainEqual({ directory: openPrDir, deleteBranch: false }),
			WAIT,
		);
		expect(statusCalls.filter((cwd) => cwd === dirtyDir)).toHaveLength(1);

		// Archiving a session with archivedDays: 0 should immediately clean it up.
		host.workSessions!.update("archive", { archived: true, archiveChangedAt: NOW });
		await vi.waitFor(
			() => expect(removed).toContainEqual({ directory: archiveNowDir, deleteBranch: false }),
			WAIT,
		);
	});

	it("skips git fetch/merge-base when headSha matches baseBranch, and fetches primary remote non-interactively otherwise", async () => {
		const fastDir = await makeTempDir();
		const ancestorDir = await makeTempDir();
		const { client, execCalls, execOptions } = makeClient({
			remotes: ["upstream"],
			isAncestor: true,
			status: (cwd) =>
				cwd === fastDir
					? cleanStatus("kilo/fast", HEAD_SHA)
					: cleanStatus("kilo/ancestor", OTHER_SHA),
		});
		const { vcs, removed } = makeVcs("main");
		const source = new StaticPullRequestSource({
			[fastDir]: {
				number: 30,
				url: "https://github.com/acme/app/pull/30",
				title: "Fast match",
				baseBranch: "main",
				headBranch: "kilo/fast",
				state: "merged",
				isDraft: false,
				headSha: HEAD_SHA,
			},
			[ancestorDir]: {
				number: 31,
				url: "https://github.com/acme/app/pull/31",
				title: "Ancestor match",
				baseBranch: "main",
				headBranch: "kilo/ancestor",
				state: "merged",
				isDraft: false,
				headSha: HEAD_SHA,
			},
		});

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activatePullRequests(sdk, { source, now: () => NOW });
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("fast", { directory: fastDir, branch: "kilo/fast" }),
					workSession("ancestor", { directory: ancestorDir, branch: "kilo/ancestor" }),
				],
			},
		});

		const pullRequests = host.kernel.kernelSdk.domainObjects.get(PullRequests)!;
		await pullRequests.methods.setActive({ windowId: "main", directories: [], visible: true });
		await vi.waitFor(
			() => expect(pullRequests.getState().byDirectory[ancestorDir]).toBeDefined(),
			WAIT,
		);

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await cleanup.methods.update({ deleteMerged: true });

		await vi.waitFor(() => expect(removed).toHaveLength(2), WAIT);
		const fetchIndex = execCalls.findIndex((args) => args[0] === "fetch");
		expect(fetchIndex).toBeGreaterThanOrEqual(0);
		expect(execCalls[fetchIndex]).toContain("--no-auto-gc");
		expect(execCalls[fetchIndex]).toContain("upstream");
		expect(execCalls.filter((args) => args[0] === "merge-base")).toHaveLength(1);
		expect(execOptions[fetchIndex]?.env).toMatchObject({
			GIT_TERMINAL_PROMPT: "0",
			GCM_INTERACTIVE: "never",
			SSH_ASKPASS_REQUIRE: "never",
		});
		expect(execOptions[fetchIndex]?.signal).toBeInstanceOf(AbortSignal);
	});

	it("previews matching worktrees for proposed cleanup rules without deleting or saving", async () => {
		const staleDir = await makeTempDir();
		const freshDir = await makeTempDir();
		const { client, statusCalls } = makeClient({});
		const { vcs, removed } = makeVcs();

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("stale", {
						directory: staleDir,
						branch: "kilo/stale",
						updatedAt: NOW - 10 * DAY_MS,
					}),
					workSession("fresh", {
						directory: freshDir,
						branch: "kilo/fresh",
						updatedAt: NOW - 2 * DAY_MS,
					}),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		await expect(
			cleanup.methods.preview({ deleteInactive: true, inactiveDays: 7 }),
		).resolves.toEqual({ matchCount: 1 });
		await expect(
			cleanup.methods.preview({ deleteInactive: true, inactiveDays: 30 }),
		).resolves.toEqual({ matchCount: 0 });
		// Already-removed worktree directories must not be counted in the confirmation preview.
		await rm(staleDir, { recursive: true, force: true });
		await expect(
			cleanup.methods.preview({ deleteInactive: true, inactiveDays: 7 }),
		).resolves.toEqual({ matchCount: 0 });
		expect(cleanup.getState().deleteInactive).toBe(false);
		expect(statusCalls).toEqual([]);
		expect(removed).toEqual([]);
	});

	it("skips deleteOnSessionDelete when removeCopy or keepCopy is set on WorkSessions.remove", async () => {
		const explicitDir = await makeTempDir();
		const keptDir = await makeTempDir();
		const autoDir = await makeTempDir();
		const { client, statusCalls } = makeClient({});
		const { vcs, removed } = makeVcs();

		const host = await bootGitMain({
			entry: definePlugin({
				register: (sdk) => {
					activateWorktreeCleanup(sdk, { client, vcs, now: () => NOW });
				},
			}),
			flags: { [SESSION_CLEANUP_FLAG]: true },
			core: null,
			workSessions: {
				workSessions: [
					workSession("explicit", { directory: explicitDir, branch: "kilo/fix", updatedAt: NOW }),
					workSession("kept", { directory: keptDir, branch: "kilo/fix", updatedAt: NOW }),
					workSession("auto", { directory: autoDir, branch: "kilo/fix", updatedAt: NOW }),
				],
			},
		});

		const cleanup = host.kernel.kernelSdk.domainObjects.get(WorktreeCleanup)!;
		const sessions = host.kernel.kernelSdk.domainObjects.get(WorkSessions)!;
		await cleanup.methods.update({ deleteOnSessionDelete: true });

		await sessions.methods.remove({ id: "explicit", removeCopy: true });
		await sessions.methods.remove({ id: "kept", keepCopy: true });
		await sessions.methods.remove({ id: "auto", removeCopy: false });

		await vi.waitFor(
			() => expect(removed).toEqual([{ directory: autoDir, deleteBranch: false }]),
			WAIT,
		);
		expect(statusCalls).toEqual([autoDir]);
	});
});
