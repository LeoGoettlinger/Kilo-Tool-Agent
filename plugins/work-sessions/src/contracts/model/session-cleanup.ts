import { z } from "zod";

import {
	defineDomainObject,
	defineExtensionPoint,
	implementation,
	method,
} from "@kilo-desktop/kernel";

import type { WorkSession } from "./work-sessions";

/** Feature flag gating Settings → Cleanup and automatic session/worktree cleanup. */
export const SESSION_CLEANUP_FLAG = "session-cleanup";

/** The built-in rule that cleans up work sessions nobody has touched for `inactiveDays`. */
export const INACTIVE_SESSION_CLEANUP_RULE = "kilo.work-sessions/inactive";

export const DEFAULT_INACTIVE_DAYS = 7;
export const MIN_INACTIVE_DAYS = 1;
export const MAX_INACTIVE_DAYS = 365;

export const inactiveDaysSchema = z.number().int().min(MIN_INACTIVE_DAYS).max(MAX_INACTIVE_DAYS);

export const sessionCleanupActionSchema = z.enum(["off", "archive", "delete"]);
export type SessionCleanupAction = z.output<typeof sessionCleanupActionSchema>;

export const sessionCleanupStateSchema = z.object({
	/** Boolean rule choices (child keep-rules and on/off entries), by contribution key. */
	rules: z.record(z.string(), z.boolean()),
	/** Per-rule cleanup action (`off`, `archive`, `delete`), by contribution key. */
	actions: z.record(z.string(), sessionCleanupActionSchema),
	inactiveDays: inactiveDaysSchema,
});
export type SessionCleanupState = z.output<typeof sessionCleanupStateSchema>;

export const sessionCleanupUpdatePatchSchema = z.object({
	rules: z.record(z.string(), z.boolean()).optional(),
	actions: z.record(z.string(), sessionCleanupActionSchema).optional(),
	inactiveDays: inactiveDaysSchema.optional(),
});
export type SessionCleanupUpdatePatch = z.output<typeof sessionCleanupUpdatePatchSchema>;

export const sessionCleanupPreviewSchema = z.object({
	/** Eligible sessions that match a `delete` rule under the proposed settings. */
	deleteCount: z.number().int().min(0),
});
export type SessionCleanupPreview = z.output<typeof sessionCleanupPreviewSchema>;

/**
 * Settings → Cleanup → Sessions: which `session-cleanup-rule` contributions
 * apply, whether each trigger archives or deletes, and how many idle days the
 * built-in inactivity rule waits. The `session-cleanup` service reads them in main.
 */
export const SessionCleanup = defineDomainObject({
	id: "kilo.work-sessions/session-cleanup",
	home: "main",
	description:
		"Which automatic session cleanup rules apply, whether they archive or delete, and after how many idle days.",
	state: sessionCleanupStateSchema,
	methods: {
		/** Merges `rules`/`actions` over the saved choices and replaces `inactiveDays` when given. */
		update: method(sessionCleanupUpdatePatchSchema, sessionCleanupStateSchema),
		/** Counts eligible sessions matching a delete rule under a proposed settings patch without saving. */
		preview: method(sessionCleanupUpdatePatchSchema, sessionCleanupPreviewSchema),
	},
});

export const sessionCleanupRuleMetadataSchema = z.object({
	title: z.string(),
	description: z.string().optional(),
	/** False: the rule always applies and Settings shows no control for it. */
	configurable: z.boolean().default(true),
	/** Whether a configurable rule defaults to active (`archive` for triggers, on for child rules). */
	defaultEnabled: z.boolean().default(false),
	/**
	 * Another rule's contribution key: this rule applies only while that one
	 * does, and Settings nests its toggle under it.
	 */
	parent: z.string().optional(),
});
export type SessionCleanupRuleMetadata = z.output<typeof sessionCleanupRuleMetadataSchema>;

/**
 * A rule's answer for one work session. `match` signals that the trigger
 * matched (carrying a `reason` for the log; the service applies the rule's
 * configured action — archive or delete). Any `keep` outweighs every match;
 * null abstains.
 */
export type SessionCleanupVerdict =
	| { readonly verdict: "match"; readonly reason: string }
	| { readonly verdict: "keep" }
	| null;

export interface SessionCleanupRuleInput {
	readonly workSession: WorkSession;
	readonly now: number;
	/**
	 * When the person last worked in the work session (ms): the last turn
	 * they started in one of its chats, else when it was created. Outcomes
	 * that happened before it (a pull request merged earlier) don't trigger.
	 */
	readonly userActivityAt: number;
}

export interface SessionCleanupRuleImplementation {
	evaluate(input: SessionCleanupRuleInput): SessionCleanupVerdict;
	/** Called whenever the rule's answers may have changed, so work sessions are checked again now. */
	subscribe?(listener: () => void): () => void;
}

/**
 * When a work session is cleaned up automatically (archived or deleted), or
 * kept from it. The `session-cleanup` service asks every applicable rule about
 * every live, unpinned, idle work session the person hasn't restored since its
 * last turn.
 */
export const SessionCleanupRule = defineExtensionPoint({
	id: "kilo.work-sessions/session-cleanup-rule",
	kind: "additive",
	description: "When a work session is cleaned up automatically, or kept from it.",
	metadata: sessionCleanupRuleMetadataSchema,
	implementation: implementation<SessionCleanupRuleImplementation>("main"),
});

/**
 * Effective action for a rule under `state`: always `"archive"` when not
 * configurable, else `state.actions[key]`, `state.rules[key]`, or
 * `defaultEnabled`; `"off"` whenever its parent is `"off"`.
 */
export function sessionCleanupRuleAction(
	rules: readonly { readonly key: string; readonly metadata: SessionCleanupRuleMetadata }[],
	key: string,
	state: SessionCleanupState,
	seen: ReadonlySet<string> = new Set(),
): SessionCleanupAction {
	const rule = rules.find((candidate) => candidate.key === key);
	if (!rule || seen.has(key)) return "off";
	const own: SessionCleanupAction = !rule.metadata.configurable
		? "archive"
		: (state.actions?.[key] ??
			(key in state.rules
				? state.rules[key]
					? "archive"
					: "off"
				: rule.metadata.defaultEnabled
					? "archive"
					: "off"));
	if (own === "off") return "off";
	const parent = rule.metadata.parent;
	if (parent === undefined) return own;
	return sessionCleanupRuleAction(rules, parent, state, new Set([...seen, key])) !== "off"
		? own
		: "off";
}

/** Whether a rule applies under `state` (its effective action is not `"off"`). */
export function isSessionCleanupRuleEnabled(
	rules: readonly { readonly key: string; readonly metadata: SessionCleanupRuleMetadata }[],
	key: string,
	state: SessionCleanupState,
	seen: ReadonlySet<string> = new Set(),
): boolean {
	return sessionCleanupRuleAction(rules, key, state, seen) !== "off";
}
