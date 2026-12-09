import { describe, expect, it } from "vitest";

import type { ChatSummary } from "@kilo-desktop/plugin-core/contracts";
import type { WorkSession } from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	DEFAULT_WORKTREE_CLEANUP_STATE,
	type PullRequest,
	type WorktreeCleanupState,
} from "../../contracts";
import {
	DAY_MS,
	evaluateTimeCleanupRules,
	groupWorktreeSessions,
	isGroupSafeForCleanup,
	isPullRequestMergedIntoDefault,
	isWorktreeCleanupEnabled,
	normalizeDirectoryKey,
} from "./rules";

const WORKTREE = "/repo/.kilo/worktrees/kilo-fix";
const BASE_TIME = Date.parse("2026-12-01T12:00:00Z");

function session(id: string, patch: Partial<WorkSession> = {}): WorkSession {
	return {
		id,
		title: "Session",
		titleSource: "default",
		pinned: false,
		archived: false,
		archiveChangedAt: 0,
		workspaceId: "w1",
		branch: "kilo/fix",
		directory: WORKTREE,
		chatIds: [],
		createdAt: BASE_TIME,
		updatedAt: BASE_TIME,
		...patch,
	};
}

function chat(id: string, status: ChatSummary["activity"]["status"] = "idle"): ChatSummary {
	return {
		id,
		title: "Chat",
		directory: WORKTREE,
		parentId: null,
		workspaceId: "w1",
		worktreeBranch: "kilo/fix",
		workspaceFolders: [],
		workSessionId: "wses_1",
		createdAt: BASE_TIME,
		updatedAt: BASE_TIME,
		activity: { status, pendingPermissionIds: [], pendingQuestionIds: [] },
	};
}

function mergedPr(patch: Partial<PullRequest> = {}): PullRequest {
	return {
		number: 42,
		url: "https://github.com/acme/app/pull/42",
		title: "Fix bug",
		baseBranch: "main",
		headBranch: "kilo/fix",
		state: "merged",
		isDraft: false,
		headSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		...patch,
	};
}

describe("worktree cleanup rules", () => {
	it("treats default state as disabled", () => {
		expect(isWorktreeCleanupEnabled(DEFAULT_WORKTREE_CLEANUP_STATE)).toBe(false);
		expect(
			isWorktreeCleanupEnabled({ ...DEFAULT_WORKTREE_CLEANUP_STATE, deleteMerged: true }),
		).toBe(true);
	});

	it("groups work sessions sharing the same worktree directory and ignores local checkout sessions", () => {
		const groups = groupWorktreeSessions([
			session("s1"),
			session("s2"),
			session("local", { directory: null, branch: null }),
		]);
		expect(groups).toHaveLength(1);
		expect(groups[0]!.sessions.map((item) => item.id)).toEqual(["s1", "s2"]);
		expect(groups[0]!.branch).toBe("kilo/fix");
	});

	it("refuses cleanup when a sharing session is pinned, busy, or disagrees on branch", () => {
		const [pinned] = groupWorktreeSessions([session("s1"), session("s2", { pinned: true })]);
		expect(isGroupSafeForCleanup(pinned!, {})).toBe(false);

		const [busy] = groupWorktreeSessions([session("s1", { chatIds: ["c1"] })]);
		expect(isGroupSafeForCleanup(busy!, { c1: chat("c1", "busy") })).toBe(false);
		expect(isGroupSafeForCleanup(busy!, { c1: chat("c1", "idle") })).toBe(true);

		const [disagreed] = groupWorktreeSessions([
			session("s1", { branch: "kilo/a" }),
			session("s2", { branch: "kilo/b" }),
		]);
		expect(isGroupSafeForCleanup(disagreed!, {})).toBe(false);
	});

	it("evaluates deleteInactive using the newest activity across all sessions sharing the worktree", () => {
		const state: WorktreeCleanupState = {
			...DEFAULT_WORKTREE_CLEANUP_STATE,
			deleteInactive: true,
			inactiveDays: 7,
		};
		const [group] = groupWorktreeSessions([
			session("old", { updatedAt: BASE_TIME }),
			session("fresh", { updatedAt: BASE_TIME + 5 * DAY_MS }),
		]);

		expect(evaluateTimeCleanupRules(group!, state, BASE_TIME + 8 * DAY_MS)).toBeNull();
		expect(evaluateTimeCleanupRules(group!, state, BASE_TIME + 12 * DAY_MS + 1)).toEqual({
			reason: "inactive:7d",
		});
	});

	it("evaluates deleteArchived only when every sharing session is archived and past archivedDays", () => {
		const state: WorktreeCleanupState = {
			...DEFAULT_WORKTREE_CLEANUP_STATE,
			deleteArchived: true,
			archivedDays: 7,
		};
		const [mixed] = groupWorktreeSessions([
			session("a", { archived: true, archiveChangedAt: BASE_TIME }),
			session("live", { archived: false }),
		]);
		expect(evaluateTimeCleanupRules(mixed!, state, BASE_TIME + 30 * DAY_MS)).toBeNull();

		const [allArchived] = groupWorktreeSessions([
			session("a", { archived: true, archiveChangedAt: BASE_TIME }),
			session("b", { archived: true, archiveChangedAt: BASE_TIME + 2 * DAY_MS }),
		]);
		expect(evaluateTimeCleanupRules(allArchived!, state, BASE_TIME + 9 * DAY_MS)).toBeNull();
		expect(evaluateTimeCleanupRules(allArchived!, state, BASE_TIME + 9 * DAY_MS + 1)).toEqual({
			reason: "archived:7d",
		});
	});

	it("deletes archived worktrees immediately when archivedDays is 0 and falls back to updatedAt when archiveChangedAt is 0", () => {
		const state: WorktreeCleanupState = {
			...DEFAULT_WORKTREE_CLEANUP_STATE,
			deleteArchived: true,
			archivedDays: 0,
		};
		const [group] = groupWorktreeSessions([
			session("a", { archived: true, archiveChangedAt: 0, updatedAt: BASE_TIME }),
		]);
		expect(evaluateTimeCleanupRules(group!, state, BASE_TIME)).toEqual({
			reason: "archived:0d",
		});
	});

	it("checks merged PRs using ancestry or exact squash/rebase headSha match", () => {
		const pr = mergedPr();
		expect(
			isPullRequestMergedIntoDefault(pr, {
				branch: "kilo/fix",
				defaultBranch: "main",
				headSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
				integrated: true,
			}),
		).toBe(true);

		// Squash merge: not an ancestor, but exact headSha + baseBranch matches.
		expect(
			isPullRequestMergedIntoDefault(pr, {
				branch: "kilo/fix",
				defaultBranch: "main",
				headSha: pr.headSha!,
				integrated: false,
			}),
		).toBe(true);

		// New commit added after squash merge: different headSha and not integrated.
		expect(
			isPullRequestMergedIntoDefault(pr, {
				branch: "kilo/fix",
				defaultBranch: "main",
				headSha: "cccccccccccccccccccccccccccccccccccccccc",
				integrated: false,
			}),
		).toBe(false);

		// Merged into a non-default base branch without being integrated into default.
		expect(
			isPullRequestMergedIntoDefault(mergedPr({ baseBranch: "release/1.0" }), {
				branch: "kilo/fix",
				defaultBranch: "main",
				headSha: pr.headSha!,
				integrated: false,
			}),
		).toBe(false);

		// Open or closed (unmerged) PRs never match.
		expect(
			isPullRequestMergedIntoDefault(mergedPr({ state: "closed" }), {
				branch: "kilo/fix",
				defaultBranch: "main",
				headSha: pr.headSha!,
				integrated: true,
			}),
		).toBe(false);
	});

	it("disqualifies a worktree group when a branch-less session shares its directory", () => {
		const groups = groupWorktreeSessions([
			session("s1", { branch: "kilo/fix", archived: true, archiveChangedAt: BASE_TIME }),
			session("adopted", { branch: null, archived: false }),
		]);
		expect(groups).toHaveLength(1);
		expect(groups[0]!.sessions.map((item) => item.id)).toEqual(["s1", "adopted"]);
		expect(groups[0]!.branch).toBeNull();
		expect(isGroupSafeForCleanup(groups[0]!, {})).toBe(false);
	});

	it("folds directory key case on both darwin and win32 to match PathIdentity", () => {
		expect(normalizeDirectoryKey("/Users/Alice/Repo", "darwin")).toBe("/users/alice/repo");
		expect(normalizeDirectoryKey("C:\\Users\\Alice\\Repo", "win32")).toBe("c:\\users\\alice\\repo");
		expect(normalizeDirectoryKey("/home/Alice/Repo", "linux")).toBe("/home/Alice/Repo");
	});
});
