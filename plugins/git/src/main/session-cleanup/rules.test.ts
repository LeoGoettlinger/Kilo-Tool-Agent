import { describe, expect, it } from "vitest";

import type { PullRequest, PullRequestsState } from "../../contracts";
import { workSession } from "../test-boot";
import {
	keepUntilLookedUp,
	keepWithPullRequest,
	matchWhenPullRequest,
	workSessionPullRequest,
} from "./rules";

const COPY = "/app/.kilo/worktrees/fix";
const CHECKOUT = "/app";
const MERGED_AT = "2026-11-20T12:00:00Z";
const CLOSED_AT = "2026-11-20T12:00:00Z";

const PULL_REQUEST: PullRequest = {
	number: 7,
	url: "https://github.com/acme/app/pull/7",
	title: "Fix",
	baseBranch: "main",
	headBranch: "kilo/fix",
	state: "open",
	isDraft: false,
};

function stateWith(
	byDirectory: Record<string, Partial<PullRequest> | null>,
	githubStatus: PullRequestsState["githubStatus"] = { status: "ready", checkedAt: 0 },
): PullRequestsState {
	return {
		byDirectory: Object.fromEntries(
			Object.entries(byDirectory).map(([directory, pullRequest]) => [
				directory,
				{
					snapshot: {
						identity: null,
						branch: pullRequest?.headBranch ?? "kilo/fix",
						repository: "acme/app",
						parentRepository: null,
						pullRequest: pullRequest ? { ...PULL_REQUEST, ...pullRequest } : null,
						githubStatus: "ready",
					},
					updatedAt: 0,
				},
			]),
		),
		githubStatus,
	};
}

const inCopy = workSession("copy", { directory: COPY, branch: "kilo/fix" });
const otherBranch = workSession("other", { directory: COPY, branch: "kilo/other" });
const inCheckout = workSession("checkout", { directory: null, branch: null });

describe("session cleanup rules", () => {
	it("takes a copy's pull request for its own branch, and the checkout's for every session in it", () => {
		const state = stateWith({ [COPY]: {}, [CHECKOUT]: { number: 9, headBranch: "feature" } });

		expect(workSessionPullRequest(state, inCopy, COPY)?.number).toBe(7);
		expect(workSessionPullRequest(state, otherBranch, COPY)).toBeNull();
		expect(workSessionPullRequest(state, inCheckout, CHECKOUT)?.number).toBe(9);
		expect(workSessionPullRequest(state, inCheckout, null)).toBeNull();
	});

	it("archives when the pull request ended after the person last worked in the session", () => {
		const before = Date.parse(MERGED_AT) - 1;
		const after = Date.parse(MERGED_AT) + 1;
		const merged = { ...PULL_REQUEST, state: "merged" as const, mergedAt: MERGED_AT };
		const closed = { ...PULL_REQUEST, state: "closed" as const, closedAt: CLOSED_AT };

		expect(matchWhenPullRequest("merged", merged, before)).toEqual({
			verdict: "match",
			reason: `pull-request:${PULL_REQUEST.url}:merged`,
		});
		expect(matchWhenPullRequest("closed", closed, before)?.verdict).toBe("match");
		expect(matchWhenPullRequest("merged", merged, after)).toBeNull();
		expect(matchWhenPullRequest("closed", merged, before)).toBeNull();
		expect(matchWhenPullRequest("merged", { ...merged, mergedAt: null }, before)).toBeNull();
		expect(matchWhenPullRequest("merged", PULL_REQUEST, before)).toBeNull();
	});

	it("keeps sessions with an open pull request, and directories not looked up while lookups can succeed", () => {
		expect(keepWithPullRequest(PULL_REQUEST)).toEqual({ verdict: "keep" });
		expect(keepWithPullRequest({ ...PULL_REQUEST, isDraft: true })).toEqual({ verdict: "keep" });
		expect(keepWithPullRequest({ ...PULL_REQUEST, state: "merged" })).toBeNull();
		expect(keepWithPullRequest({ ...PULL_REQUEST, state: "closed" })).toBeNull();
		expect(keepWithPullRequest(null)).toBeNull();

		expect(keepUntilLookedUp(stateWith({}), COPY)).toEqual({ verdict: "keep" });
		expect(keepUntilLookedUp(stateWith({}, null), COPY)).toEqual({ verdict: "keep" });
		expect(keepUntilLookedUp(stateWith({ [COPY]: null }), COPY)).toBeNull();
		expect(
			keepUntilLookedUp(stateWith({}, { status: "unauthenticated", checkedAt: 0 }), COPY),
		).toBeNull();
		expect(keepUntilLookedUp(stateWith({}), null)).toBeNull();
	});
});
