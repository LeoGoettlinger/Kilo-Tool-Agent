import { describe, expect, it, vi } from "vitest";

import { testPlugin } from "@kilo-desktop/kernel/testing";

import {
	DEFAULT_INACTIVE_DAYS,
	INACTIVE_SESSION_CLEANUP_RULE,
	SESSION_CLEANUP_FLAG,
	SessionCleanup,
	SessionCleanupRule,
	Vcs,
	type SessionCleanupRuleImplementation,
	type VcsImplementation,
} from "../../contracts";
import {
	bootWorkSessions,
	chat,
	FakeCore,
	FakeVcs,
	storageWithWorkspaces,
	type MemoryStorage,
} from "../test-boot";

const DAY = 24 * 60 * 60 * 1000;
const WAIT = { timeout: 5_000 };

/** A plugin contributing session-cleanup rules, as kilo.git does. */
function rulesPlugin(
	entries: Record<string, unknown>[],
	implementations: Record<string, SessionCleanupRuleImplementation>,
) {
	return testPlugin("kilo.git", {
		manifest: {
			contributes: { extensions: { "kilo.work-sessions/session-cleanup-rule": entries } },
		},
		entry: {
			register: (sdk) => {
				for (const [id, implementation] of Object.entries(implementations)) {
					sdk.extensions.implement(SessionCleanupRule, id, implementation);
				}
			},
		},
	});
}

/**
 * Archives work sessions titled "marker": once one is archived, the check
 * that saw every earlier work session has run, so their state is final.
 */
const MARKER_RULE = { id: "marker", title: "Marker", configurable: false };
const markerRule: SessionCleanupRuleImplementation = {
	evaluate: ({ workSession }) =>
		workSession.title === "marker" ? { verdict: "match", reason: "marker" } : null,
};

async function boot(
	options: {
		storage?: MemoryStorage;
		core?: FakeCore;
		plugins?: ReturnType<typeof rulesPlugin>[];
		flag?: boolean;
	} = {},
) {
	let clock = 1_000;
	let at = 1_000;
	const booted = await bootWorkSessions({
		...(options.storage ? { storage: options.storage } : {}),
		...(options.core ? { core: options.core } : {}),
		...(options.plugins ? { plugins: options.plugins } : {}),
		host: { flagOverrides: { [SESSION_CLEANUP_FLAG]: options.flag ?? true } },
		now: () => ++clock,
		options: { sessionCleanup: () => ({ now: () => at }) },
	});
	const sessionCleanup = booted.get.get(SessionCleanup)!;
	return {
		...booted,
		sessionCleanup,
		/** Creates a marker and waits until a check archived it. */
		async checked() {
			const marker = await booted.workSessions.methods.create({
				workspaceId: "w1",
				title: "marker",
			});
			await vi.waitFor(() => expect(booted.byId(marker.id)?.archived).toBe(true), WAIT);
		},
		/** Moves automatic archiving's clock; work sessions keep their own. */
		advance(ms: number) {
			at += ms;
		},
		archived: () =>
			booted
				.list()
				.filter((workSession) => workSession.archived && workSession.title !== "marker")
				.map((workSession) => workSession.title),
	};
}

describe("session cleanup", () => {
	it("archives work sessions inactive longer than the set days, 7 by default, unless pinned or busy", async () => {
		const core = new FakeCore();
		const host = await boot({
			core,
			plugins: [rulesPlugin([MARKER_RULE], { marker: markerRule })],
		});
		expect(host.sessionCleanup.getState().inactiveDays).toBe(DEFAULT_INACTIVE_DAYS);
		await host.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "archive" },
		});
		await host.workSessions.methods.create({ workspaceId: "w1", title: "idle" });
		const pinned = await host.workSessions.methods.create({ workspaceId: "w1", title: "pinned" });
		await host.workSessions.methods.setPinned({ id: pinned.id, pinned: true });
		const busy = await host.workSessions.methods.create({ workspaceId: "w1", title: "busy" });
		core.upsert(
			chat("ses_busy", {
				workSessionId: busy.id,
				activity: { status: "busy", pendingPermissionIds: [], pendingQuestionIds: [] },
			}),
		);
		await vi.waitFor(() => expect(host.byId(busy.id)?.chatIds).toEqual(["ses_busy"]), WAIT);
		host.advance((DEFAULT_INACTIVE_DAYS + 1) * DAY);

		await host.sessionCleanup.methods.update({ inactiveDays: DEFAULT_INACTIVE_DAYS + 2 });
		await host.checked();
		expect(host.archived()).toEqual([]);

		await host.sessionCleanup.methods.update({ inactiveDays: DEFAULT_INACTIVE_DAYS });

		await vi.waitFor(() => expect(host.archived()).toEqual(["idle"]), WAIT);
	});

	it("keeps a work session any applicable rule keeps, and applies a child rule only under its parent", async () => {
		const host = await boot({
			plugins: [
				rulesPlugin(
					[
						{
							id: "keep",
							title: "Keep",
							configurable: true,
							parent: INACTIVE_SESSION_CLEANUP_RULE,
						},
						MARKER_RULE,
					],
					{
						keep: {
							evaluate: ({ workSession }) =>
								workSession.title === "idle" ? { verdict: "keep" } : null,
						},
						marker: markerRule,
					},
				),
			],
		});
		await host.workSessions.methods.create({ workspaceId: "w1", title: "idle" });
		host.advance(30 * DAY);

		await host.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "archive" },
			rules: { "kilo.git/keep": true },
		});
		await host.checked();
		expect(host.archived()).toEqual([]);

		await host.sessionCleanup.methods.update({ rules: { "kilo.git/keep": false } });
		await vi.waitFor(() => expect(host.archived()).toEqual(["idle"]), WAIT);
	});

	it("leaves a restored work session alone until its next turn starts", async () => {
		const core = new FakeCore();
		const listeners = new Set<() => void>();
		const host = await boot({
			core,
			plugins: [
				rulesPlugin([{ id: "closed", title: "Closed", configurable: false }, MARKER_RULE], {
					marker: markerRule,
					closed: {
						evaluate: ({ workSession }) =>
							workSession.title === "done" ? { verdict: "match", reason: "closed" } : null,
						subscribe: (listener) => {
							listeners.add(listener);
							return () => listeners.delete(listener);
						},
					},
				}),
			],
		});
		const done = await host.workSessions.methods.create({ workspaceId: "w1", title: "done" });
		core.upsert(chat("ses_done", { workSessionId: done.id }));
		await vi.waitFor(() => expect(host.archived()).toEqual(["done"]), WAIT);

		await host.workSessions.methods.setArchived({ id: done.id, archived: false });
		for (const listener of listeners) listener();
		await host.checked();
		expect(host.archived()).toEqual([]);

		core.emit("turn-started", { chatId: "ses_done" });
		await vi.waitFor(() => expect(host.archived()).toEqual(["done"]), WAIT);
	});

	it("tells rules when the person last sent a message in the work session", async () => {
		const core = new FakeCore();
		const seen: number[] = [];
		const host = await boot({
			core,
			plugins: [
				rulesPlugin([{ id: "watch", title: "Watch", configurable: false }, MARKER_RULE], {
					marker: markerRule,
					watch: {
						evaluate: ({ workSession, userActivityAt }) => {
							if (workSession.title === "watched") seen.push(userActivityAt);
							return null;
						},
					},
				}),
			],
		});
		const watched = await host.workSessions.methods.create({ workspaceId: "w1", title: "watched" });
		core.upsert(chat("ses_root", { workSessionId: watched.id }));
		core.upsert(chat("ses_sub", { workSessionId: watched.id, parentId: "ses_root" }));
		await host.checked();
		expect(seen.at(-1)).toBe(watched.updatedAt);

		host.advance(DAY);
		core.emit("user-message", { chatId: "ses_sub", messageId: "m0", text: "agent" });
		await host.checked();
		expect(seen.at(-1)).toBe(watched.updatedAt);

		core.emit("user-message", { chatId: "ses_root", messageId: "m1", text: "hi" });
		await host.checked();
		expect(seen.at(-1)).toBe(1_000 + DAY);
	});

	it("keeps the person's settings across restarts", async () => {
		const storage = storageWithWorkspaces();
		const first = await boot({ storage });
		await first.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
			inactiveDays: 30,
		});

		const second = await boot({ storage });

		expect(second.sessionCleanup.getState()).toEqual({
			rules: { [INACTIVE_SESSION_CLEANUP_RULE]: true },
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
			inactiveDays: 30,
		});
	});

	it("deletes matching sessions when a rule action is set to delete, while skipping sessions with uncommitted worktree changes", async () => {
		const vcs = new FakeVcs();
		const implementation: VcsImplementation = {
			...vcs.implementation,
			hasCopyWork: async ({ directory }) => directory.endsWith("/brave-fox"),
		};
		const vcsPlugin = testPlugin("kilo.git", {
			manifest: {
				contributes: {
					extensions: {
						"kilo.work-sessions/vcs": [{ id: "git" }],
						"kilo.work-sessions/session-cleanup-rule": [MARKER_RULE],
					},
				},
			},
			entry: {
				register: (sdk) => {
					sdk.extensions.implement(Vcs, "git", implementation);
					sdk.extensions.implement(SessionCleanupRule, "marker", markerRule);
				},
			},
		});
		const host = await boot({ plugins: [vcsPlugin] });
		const clean = await host.workSessions.methods.create({ workspaceId: "w1", title: "clean" });
		const dirty = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "dirty",
			isolation: { kind: "new-copy" },
		});
		await host.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
			inactiveDays: 7,
		});

		host.advance(8 * DAY);
		await host.sessionCleanup.methods.update({ inactiveDays: 7 });

		await vi.waitFor(() => expect(host.byId(clean.id)).toBeUndefined(), WAIT);
		expect(host.byId(dirty.id)).toBeDefined();
		expect(vcs.log.filter((entry) => entry.startsWith("remove "))).toEqual([]);
	});

	it("fails closed when no VCS is registered or strict uncommitted-work check throws", async () => {
		const vcs = new FakeVcs();
		const calls: { directory: string; strict?: boolean }[] = [];
		const implementation: VcsImplementation = {
			...vcs.implementation,
			hasCopyWork: async (input) => {
				calls.push(input);
				throw new Error("git failed");
			},
		};
		const vcsPlugin = testPlugin("kilo.git", {
			manifest: {
				contributes: {
					extensions: {
						"kilo.work-sessions/vcs": [{ id: "git" }],
						"kilo.work-sessions/session-cleanup-rule": [MARKER_RULE],
					},
				},
			},
			entry: {
				register: (sdk) => {
					sdk.extensions.implement(Vcs, "git", implementation);
					sdk.extensions.implement(SessionCleanupRule, "marker", markerRule);
				},
			},
		});
		const host = await boot({ plugins: [vcsPlugin] });
		const session = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "copy",
			isolation: { kind: "new-copy" },
		});
		await host.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
			inactiveDays: 7,
		});
		host.advance(8 * DAY);
		await host.sessionCleanup.methods.update({ inactiveDays: 7 });

		await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0), WAIT);
		expect(calls[0]?.strict).toBe(true);
		expect(host.byId(session.id)).toBeDefined();
	});

	it("cancels auto-deletion when the session is pinned while uncommitted-work check is in flight", async () => {
		const vcs = new FakeVcs();
		let finishCheck: ((dirty: boolean) => void) | null = null;
		const implementation: VcsImplementation = {
			...vcs.implementation,
			hasCopyWork: () =>
				new Promise<boolean>((resolve) => {
					finishCheck = resolve;
				}),
		};
		const vcsPlugin = testPlugin("kilo.git", {
			manifest: {
				contributes: {
					extensions: {
						"kilo.work-sessions/vcs": [{ id: "git" }],
						"kilo.work-sessions/session-cleanup-rule": [MARKER_RULE],
					},
				},
			},
			entry: {
				register: (sdk) => {
					sdk.extensions.implement(Vcs, "git", implementation);
					sdk.extensions.implement(SessionCleanupRule, "marker", markerRule);
				},
			},
		});
		const host = await boot({ plugins: [vcsPlugin] });
		const session = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "raced",
			isolation: { kind: "new-copy" },
		});
		host.advance(8 * DAY);
		await host.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
			inactiveDays: 7,
		});

		await vi.waitFor(() => expect(finishCheck).not.toBeNull(), WAIT);
		await host.workSessions.methods.setPinned({ id: session.id, pinned: true });
		finishCheck!(false);
		// A second unpinned local session proves the check cycle completed cleanly.
		const sentinel = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "sentinel",
		});
		await vi.waitFor(() => expect(host.byId(sentinel.id)).toBeUndefined(), WAIT);

		expect(host.byId(session.id)?.pinned).toBe(true);
	});

	it("applies a cooldown before re-probing a dirty worktree matched by a delete rule", async () => {
		const vcs = new FakeVcs();
		const hasCopyWork = vi.fn(async () => true);
		const implementation: VcsImplementation = {
			...vcs.implementation,
			hasCopyWork,
		};
		const vcsPlugin = testPlugin("kilo.git", {
			manifest: {
				contributes: {
					extensions: {
						"kilo.work-sessions/vcs": [{ id: "git" }],
						"kilo.work-sessions/session-cleanup-rule": [MARKER_RULE],
					},
				},
			},
			entry: {
				register: (sdk) => {
					sdk.extensions.implement(Vcs, "git", implementation);
					sdk.extensions.implement(SessionCleanupRule, "marker", markerRule);
				},
			},
		});
		const host = await boot({ plugins: [vcsPlugin] });
		await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "dirty",
			isolation: { kind: "new-copy" },
		});
		host.advance(8 * DAY);
		await host.sessionCleanup.methods.update({
			actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
			inactiveDays: 7,
		});

		await vi.waitFor(() => expect(hasCopyWork).toHaveBeenCalledTimes(1), WAIT);
		// Trigger another check via an unpinned local session that gets deleted in the same sweep.
		const sentinel = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "other",
		});
		await vi.waitFor(() => expect(host.byId(sentinel.id)).toBeUndefined(), WAIT);
		expect(hasCopyWork).toHaveBeenCalledTimes(1);
	});

	it("previews matching session counts under a proposed patch without saving or mutating sessions", async () => {
		const host = await boot();
		const oldSession = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "old",
		});
		const pinnedSession = await host.workSessions.methods.create({
			workspaceId: "w1",
			title: "pinned",
		});
		await host.workSessions.methods.setPinned({ id: pinnedSession.id, pinned: true });
		host.advance(10 * DAY);

		await expect(
			host.sessionCleanup.methods.preview({
				actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
				inactiveDays: 7,
			}),
		).resolves.toEqual({ deleteCount: 1 });
		await expect(
			host.sessionCleanup.methods.preview({
				actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
				inactiveDays: 30,
			}),
		).resolves.toEqual({ deleteCount: 0 });
		expect(host.byId(oldSession.id)).toBeDefined();
		expect(host.sessionCleanup.getState().actions[INACTIVE_SESSION_CLEANUP_RULE]).toBeUndefined();
	});
});
