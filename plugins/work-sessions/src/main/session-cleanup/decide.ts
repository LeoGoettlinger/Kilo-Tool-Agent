import {
	sessionCleanupRuleAction,
	type SessionCleanupRuleImplementation,
	type SessionCleanupRuleInput,
	type SessionCleanupRuleMetadata,
	type SessionCleanupState,
} from "../../contracts/model";

export interface SessionCleanupRuleEntry {
	readonly key: string;
	readonly metadata: SessionCleanupRuleMetadata;
	readonly implementation: SessionCleanupRuleImplementation;
}

export interface SessionCleanupDecision {
	readonly action: "archive" | "delete";
	readonly reason: string;
}

/**
 * Asks every applicable rule about one work session: any `keep` outweighs
 * every match (so a rule that wants to keep a work session always wins,
 * regardless of plugin registration order); otherwise a matching rule with
 * action `"delete"` wins over `"archive"`, and the first matching rule's
 * reason wins within the same action. A rule that throws is treated as
 * abstaining so a broken plugin can't stop the rest or falsely clean up.
 */
export function decideSessionCleanup(
	rules: readonly SessionCleanupRuleEntry[],
	state: SessionCleanupState,
	input: SessionCleanupRuleInput,
	onError: (key: string, error: unknown) => void,
): SessionCleanupDecision | null {
	let archiveReason: string | null = null;
	let deleteReason: string | null = null;
	for (const rule of rules) {
		const configured = sessionCleanupRuleAction(rules, rule.key, state);
		if (configured === "off") continue;
		let verdict;
		try {
			verdict = rule.implementation.evaluate(input);
		} catch (error) {
			onError(rule.key, error);
			continue;
		}
		if (!verdict) continue;
		if (verdict.verdict === "keep") return null;
		if (configured === "delete") {
			deleteReason ??= verdict.reason;
		} else {
			archiveReason ??= verdict.reason;
		}
	}
	if (deleteReason !== null) return { action: "delete", reason: deleteReason };
	if (archiveReason !== null) return { action: "archive", reason: archiveReason };
	return null;
}
