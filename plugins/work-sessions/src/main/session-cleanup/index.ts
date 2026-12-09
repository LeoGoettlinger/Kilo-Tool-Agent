import {
	KernelService,
	KernelSystem,
	mainHost,
	type DomainObjectProvider,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import { Chats, type ChatSummary } from "@kilo-desktop/plugin-core/contracts";

import {
	DEFAULT_INACTIVE_DAYS,
	SessionCleanup,
	SessionCleanupRule,
	Vcs,
	WorkSessions,
	type SessionCleanupAction,
	type SessionCleanupState,
	type WorkSession,
} from "../../contracts/model";
import { decideSessionCleanup, type SessionCleanupRuleEntry } from "./decide";

export interface SessionCleanupOptions {
	readonly now?: () => number;
	/** How often every work session is checked even when nothing changed (default: every minute). */
	readonly checkIntervalMs?: number;
	/** Cooldown before re-probing a dirty worktree matched by a `delete` rule (default: 1 hour). */
	readonly dirtyCooldownMs?: number;
}

interface PersistedSessionCleanup extends Record<string, unknown>, SessionCleanupState {
	/** When the person last sent a message in each work session (ms). */
	lastUserMessageAt: Record<string, number>;
	/** Work sessions the person restored, left alone until their next turn starts. */
	restored: Record<string, true>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DIRTY_DELETE_COOLDOWN_MS = 60 * 60 * 1000;

const isBusy = (chat: ChatSummary | undefined) =>
	chat !== undefined &&
	(chat.activity.status !== "idle" ||
		chat.activity.pendingPermissionIds.length > 0 ||
		chat.activity.pendingQuestionIds.length > 0);

/**
 * Automatic session cleanup: the `kilo.work-sessions/session-cleanup` settings
 * and the `session-cleanup` service that applies `session-cleanup-rule`
 * contributions.
 *
 * - Ownership: rules (this plugin's `inactive`, kilo.git's pull request
 *   rules) only answer per work session; this service alone archives (through
 *   `WorkSessions.setArchived`, local and undoable per decision #40) or
 *   deletes (through `WorkSessions.remove({ removeCopy: false })` after
 *   confirming no uncommitted copy work).
 * - Combining: a non-configurable rule always applies, a configurable one
 *   when the person (or its default) turned it on and its parent applies. Any
 *   `keep` beats every `match`.
 * - Candidates: live, unpinned work sessions none of whose chats is working
 *   or waiting for the person, and that the person hasn't restored since
 *   their last turn started (a restore holds until the next turn).
 * - Rules get when the person last worked in the work session: the last
 *   message they sent in one of its root chats (`user-message`), else its
 *   creation. A work session seen for the first time without one takes its
 *   `updatedAt`, so outcomes from before this release don't trigger cleanup.
 * - Both are kept in kv (`session-cleanup`) and dropped with their work session.
 * - Checks run serially and coalesce: at start, when settings, work sessions
 *   or rule contributions change, when a rule's `subscribe` fires, after the
 *   computer wakes, and every `checkIntervalMs`.
 */
export function activateSessionCleanup(sdk: PluginSdk, options: SessionCleanupOptions = {}): void {
	const now = options.now ?? Date.now;
	const dirtyCooldownMs = options.dirtyCooldownMs ?? DIRTY_DELETE_COOLDOWN_MS;
	const store = mainHost(sdk).storage.kv<PersistedSessionCleanup>({
		namespace: "session-cleanup",
		defaults: {
			rules: {},
			actions: {},
			inactiveDays: DEFAULT_INACTIVE_DAYS,
			lastUserMessageAt: {},
			restored: {},
		},
	});
	// Hydrate persisted state once; KV store snapshots read and parse JSON from disk synchronously.
	const initial = store.snapshot();
	let lastUserMessageAt: Record<string, number> = { ...initial.lastUserMessageAt };
	let restored: Record<string, true> = { ...initial.restored };
	const dirtyWorktrees = new Map<
		string,
		{ readonly checkedAt: number; readonly updatedAt: number }
	>();
	const initialSettings: SessionCleanupState = {
		rules: { ...initial.rules },
		actions: { ...(initial.actions ?? {}) },
		inactiveDays: initial.inactiveDays,
	};

	function mergeSettings(
		current: SessionCleanupState,
		patch: {
			readonly rules?: Record<string, boolean> | undefined;
			readonly actions?: Record<string, SessionCleanupAction> | undefined;
			readonly inactiveDays?: number | undefined;
		},
	): SessionCleanupState {
		const nextRules: Record<string, boolean> = { ...current.rules, ...patch.rules };
		const nextActions: Record<string, SessionCleanupAction> = {
			...current.actions,
		};
		if (patch.rules) {
			for (const [key, enabled] of Object.entries(patch.rules)) {
				if (key in nextActions) {
					nextActions[key] = enabled
						? nextActions[key] === "delete"
							? "delete"
							: "archive"
						: "off";
				}
			}
		}
		if (patch.actions) {
			for (const [key, action] of Object.entries(patch.actions)) {
				nextActions[key] = action;
				nextRules[key] = action !== "off";
			}
		}
		return {
			rules: nextRules,
			actions: nextActions,
			inactiveDays: patch.inactiveDays ?? current.inactiveDays,
		};
	}

	let previewInactiveDays: number | null = null;

	const provider: DomainObjectProvider<typeof SessionCleanup> = sdk.domainObjects.provide(
		SessionCleanup,
		() => ({
			initialState: initialSettings,
			methods: {
				update: (patch) => {
					const next = mergeSettings(provider.state, patch);
					store.set(next);
					dirtyWorktrees.clear();
					provider.setState(next);
					requestCheck();
					return provider.state;
				},
				preview: (patch) => {
					const active = rules();
					if (active.length === 0) return { deleteCount: 0 };
					const next = mergeSettings(provider.state, patch);
					const at = now();
					let deleteCount = 0;
					previewInactiveDays = next.inactiveDays;
					try {
						for (const workSession of candidates()) {
							const recorded = lastUserMessageAt[workSession.id] ?? workSession.updatedAt;
							const decision = decideSessionCleanup(
								active,
								next,
								{ workSession, now: at, userActivityAt: Math.max(workSession.createdAt, recorded) },
								(key, error) => sdk.logger.warn(`Session cleanup rule ${key} failed`, error),
							);
							if (decision?.action === "delete") deleteCount += 1;
						}
					} finally {
						previewInactiveDays = null;
					}
					return { deleteCount };
				},
			},
		}),
	);

	sdk.extensions.implement(SessionCleanupRule, "inactive", {
		evaluate: ({ workSession, now: at }) =>
			at - workSession.updatedAt > (previewInactiveDays ?? provider.state.inactiveDays) * DAY_MS
				? { verdict: "match", reason: `inactive:${workSession.updatedAt}` }
				: null,
	});

	function rules(): SessionCleanupRuleEntry[] {
		return sdk.extensions.list(SessionCleanupRule).flatMap((contribution) =>
			contribution.implementation
				? [
						{
							key: contribution.key,
							metadata: contribution.metadata,
							implementation: contribution.implementation,
						},
					]
				: [],
		);
	}

	function isEligibleCandidate(
		workSession: WorkSession,
		chats: Record<string, ChatSummary>,
	): boolean {
		return (
			!workSession.archived &&
			!workSession.pinned &&
			!restored[workSession.id] &&
			!workSession.chatIds.some((chatId) => isBusy(chats[chatId]))
		);
	}

	function candidates(): WorkSession[] {
		const chats = sdk.domainObjects.get(Chats)?.getState().chats ?? {};
		return (sdk.domainObjects.get(WorkSessions)?.getState().workSessions ?? []).filter(
			(workSession) => isEligibleCandidate(workSession, chats),
		);
	}

	/** The work session a root chat belongs to; subagents' messages come from the agent. */
	function rootChatWorkSession(chatId: string): string | null {
		const chat = sdk.domainObjects.get(Chats)?.getState().chats[chatId];
		if (!chat || chat.parentId !== null) return null;
		if (chat.workSessionId !== null) return chat.workSessionId;
		// Adopted and origin-imported root chats carry `workSessionId: null` and link via `chatIds`.
		return (
			sdk.domainObjects
				.get(WorkSessions)
				?.getState()
				.workSessions.find((workSession) => workSession.chatIds.includes(chatId))?.id ?? null
		);
	}

	function recordUserMessage(chatId: string): void {
		const id = rootChatWorkSession(chatId);
		if (!id) return;
		lastUserMessageAt = { ...lastUserMessageAt, [id]: now() };
		store.set({ lastUserMessageAt });
	}

	function releaseRestored(chatId: string): void {
		const id = rootChatWorkSession(chatId);
		if (!id || !restored[id]) return;
		const { [id]: _released, ...rest } = restored;
		restored = rest;
		store.set({ restored });
		requestCheck();
	}

	function holdRestored({ before, after }: { before: WorkSession; after: WorkSession }): void {
		if (!before.archived || after.archived) return;
		restored = { ...restored, [after.id]: true };
		store.set({ restored });
	}

	/** When the person last worked in each work session, first seen ones taking their `updatedAt`. */
	function userActivityAt(workSession: WorkSession, pendingTimes: Record<string, number>): number {
		let recorded = lastUserMessageAt[workSession.id] ?? pendingTimes[workSession.id];
		if (recorded === undefined) {
			recorded = workSession.updatedAt;
			pendingTimes[workSession.id] = recorded;
		}
		return Math.max(workSession.createdAt, recorded);
	}

	function prune(): void {
		const live = new Set(
			(sdk.domainObjects.get(WorkSessions)?.getState().workSessions ?? []).map(({ id }) => id),
		);
		const keep = <T>(record: Record<string, T>) =>
			Object.fromEntries(Object.entries(record).filter(([id]) => live.has(id)));
		const nextTimes = keep(lastUserMessageAt);
		const nextRestored = keep(restored);
		const timesChanged = Object.keys(nextTimes).length !== Object.keys(lastUserMessageAt).length;
		const restoredChanged = Object.keys(nextRestored).length !== Object.keys(restored).length;
		if (timesChanged || restoredChanged) {
			lastUserMessageAt = nextTimes;
			restored = nextRestored;
			store.set({ lastUserMessageAt, restored });
		}
		for (const key of dirtyWorktrees.keys()) {
			const sessionId = key.slice(0, key.indexOf("\0"));
			if (!live.has(sessionId)) dirtyWorktrees.delete(key);
		}
	}

	async function hasUncommittedWork(workSession: WorkSession): Promise<boolean> {
		if (!workSession.directory) return false;
		const vcs = sdk.extensions.exclusive(Vcs).winner?.implementation;
		// Without a VCS provider we cannot verify the worktree is clean — fail closed.
		if (!vcs) return true;
		try {
			return await vcs.hasCopyWork({ directory: workSession.directory, strict: true });
		} catch {
			// If we cannot inspect the worktree, err on the side of keeping the session.
			return true;
		}
	}

	/**
	 * Re-verify eligibility, settings, and rule verdict immediately before mutating a
	 * session so state changes during async checks cannot archive or delete live work.
	 */
	function confirmDecision(
		workSessionId: string,
		expectedAction: "archive" | "delete",
		pendingTimes: Record<string, number>,
	): boolean {
		if (!started) return false;
		const workSessions = sdk.domainObjects.get(WorkSessions);
		if (!workSessions) return false;
		const live = workSessions
			.getState()
			.workSessions.find((candidate) => candidate.id === workSessionId);
		if (!live) return false;
		const chats = sdk.domainObjects.get(Chats)?.getState().chats ?? {};
		if (!isEligibleCandidate(live, chats)) return false;
		const latestRules = rules();
		const recheck = decideSessionCleanup(
			latestRules,
			provider.state,
			{ workSession: live, now: now(), userActivityAt: userActivityAt(live, pendingTimes) },
			(key, error) => sdk.logger.warn(`Session cleanup rule ${key} failed`, error),
		);
		return recheck?.action === expectedAction;
	}

	async function check(): Promise<void> {
		if (!started) return;
		const workSessions = sdk.domainObjects.get(WorkSessions);
		if (!workSessions) return;
		const active = rules();
		if (active.length === 0) return;
		const state = provider.state;
		const at = now();
		const pendingTimes: Record<string, number> = {};
		const flushPendingTimes = () => {
			if (Object.keys(pendingTimes).length === 0) return;
			lastUserMessageAt = { ...lastUserMessageAt, ...pendingTimes };
			for (const key of Object.keys(pendingTimes)) delete pendingTimes[key];
			store.set({ lastUserMessageAt });
		};
		try {
			for (const workSession of candidates()) {
				if (!started) return;
				const decision = decideSessionCleanup(
					active,
					state,
					{ workSession, now: at, userActivityAt: userActivityAt(workSession, pendingTimes) },
					(key, error) => sdk.logger.warn(`Session cleanup rule ${key} failed`, error),
				);
				if (!decision) continue;
				try {
					if (decision.action === "delete") {
						const dirtyKey = workSession.directory
							? `${workSession.id}\0${workSession.directory}`
							: null;
						if (dirtyKey) {
							const cachedDirty = dirtyWorktrees.get(dirtyKey);
							if (
								cachedDirty &&
								cachedDirty.updatedAt === workSession.updatedAt &&
								at - cachedDirty.checkedAt < dirtyCooldownMs
							) {
								continue;
							}
						}
						// Never auto-delete a session whose worktree still has uncommitted changes.
						// react-doctor-disable-next-line react-doctor/async-await-in-loop
						if (await hasUncommittedWork(workSession)) {
							if (dirtyKey) {
								dirtyWorktrees.set(dirtyKey, {
									checkedAt: now(),
									updatedAt: workSession.updatedAt,
								});
							}
							continue;
						}
						if (dirtyKey) dirtyWorktrees.delete(dirtyKey);
						if (!confirmDecision(workSession.id, "delete", pendingTimes)) continue;
						// react-doctor-disable-next-line react-doctor/async-await-in-loop
						await workSessions.methods.remove({ id: workSession.id, removeCopy: false });
						sdk.logger.info(
							`Deleted work session ${workSession.id} automatically (${decision.reason})`,
						);
					} else {
						if (!confirmDecision(workSession.id, "archive", pendingTimes)) continue;
						// Archiving one at a time keeps each write and its `updated` event in order.
						// react-doctor-disable-next-line react-doctor/async-await-in-loop
						await workSessions.methods.setArchived({ id: workSession.id, archived: true });
						sdk.logger.info(
							`Archived work session ${workSession.id} automatically (${decision.reason})`,
						);
					}
				} catch (error) {
					sdk.logger.warn(
						`Could not ${decision.action} work session ${workSession.id} automatically`,
						error,
					);
				}
			}
		} finally {
			flushPendingTimes();
			prune();
		}
	}

	let running = false;
	let requested = false;
	let scheduled = false;
	let started = false;
	function requestCheck(): void {
		if (!started) return;
		requested = true;
		if (running || scheduled) return;
		scheduled = true;
		queueMicrotask(() => {
			scheduled = false;
			if (!started || running || !requested) return;
			running = true;
			void (async () => {
				try {
					while (requested && started) {
						requested = false;
						// react-doctor-disable-next-line react-doctor/async-await-in-loop
						await check().catch((error: unknown) =>
							sdk.logger.warn("Session cleanup check failed", error),
						);
					}
				} finally {
					running = false;
					if (requested && started) requestCheck();
				}
			})();
		});
	}

	const stops: (() => void)[] = [];
	let ruleStops: (() => void)[] = [];
	let stopWorkSessions = () => {};
	let stopChats = () => {};
	let stopResume = () => {};
	function followRules(): void {
		for (const stop of ruleStops) stop();
		ruleStops = rules().flatMap((rule) => rule.implementation.subscribe?.(requestCheck) ?? []);
	}

	sdk.extensions.implement(KernelService, "session-cleanup", {
		start: () => {
			started = true;
			followRules();
			stops.push(
				sdk.extensions.subscribe(SessionCleanupRule, () => {
					followRules();
					requestCheck();
				}),
				sdk.domainObjects.track(WorkSessions, {
					added: (handle) => {
						const stops = [handle.subscribe(requestCheck), handle.on("updated", holdRestored)];
						stopWorkSessions = () => {
							for (const stop of stops) stop();
						};
						requestCheck();
					},
					removed: () => stopWorkSessions(),
				}),
				sdk.domainObjects.track(Chats, {
					added: (handle) => {
						const stops = [
							handle.on("user-message", ({ chatId }) => recordUserMessage(chatId)),
							handle.on("turn-started", ({ chatId }) => releaseRestored(chatId)),
						];
						stopChats = () => {
							for (const stop of stops) stop();
						};
					},
					removed: () => stopChats(),
				}),
				sdk.domainObjects.track(KernelSystem, {
					added: (system) => {
						stopResume = system.on("resume", requestCheck);
					},
					removed: () => stopResume(),
				}),
			);
			const timer = setInterval(requestCheck, options.checkIntervalMs ?? 60 * 1000);
			timer.unref?.();
			stops.push(() => clearInterval(timer));
			requestCheck();
		},
		stop: () => {
			started = false;
			dirtyWorktrees.clear();
			for (const stop of [
				...stops.splice(0),
				...ruleStops,
				stopWorkSessions,
				stopChats,
				stopResume,
			])
				stop();
			ruleStops = [];
		},
	});
}
