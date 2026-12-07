import type { ChatSummary } from "@kilo-desktop/plugin-core/contracts";

import type { AutoAnswerPolicy } from "../../contracts";

export interface HeldPanePermissionsOptions {
	/** Which permission requests auto-approve will currently hold and answer. */
	readonly autoAnswerPolicy: () => AutoAnswerPolicy;
	/** Permission ids `AutoApprove` is actively holding. */
	readonly autoApproveHolding: () => readonly string[];
	/** Reads the request to decide whether auto-approve will take it. */
	readonly willAutoAnswer: (chatId: string, permissionId: string) => Promise<boolean>;
	/** Upper bound before a still-pending permission is revealed on the tab. */
	readonly revealAfterMs: number;
	/** Called when an async check or reveal timer changes the hidden set. */
	readonly onChange: () => void;
}

export interface HeldPanePermissions {
	/** Updates holds for the tracked chats and returns permission ids to hide from `attention`. */
	sync(chats: Readonly<Record<string, ChatSummary>>): ReadonlySet<string>;
	/** Cancels all reveal timers and clears tracked state. */
	dispose(): void;
}

interface HoldEntry {
	readonly timer: ReturnType<typeof setTimeout>;
}

/**
 * Tracks pending permissions that `ChatPanes` should keep out of a pane tab's
 * `attention` badge while `AutoApprove` reads and answers them.
 *
 * `Chats` publishes `pendingPermissionIds` before `AutoApprove` finishes
 * reading a request's metadata and adding it to `AutoApprove.holding`. Without
 * holding candidates up front when auto-approve is active, every auto-answered
 * permission would flash the Agent/Subagent tab yellow for ~30ms.
 *
 * Invariants:
 * - A permission is only held when `AutoApprove.holding` lists it or when
 *   auto-approve could answer it (`policy !== "off"`).
 * - Any request that needs a person, fails to read, is released by
 *   `AutoApprove.holding` while still pending, or outlives `revealAfterMs` is
 *   immediately promoted to `shown` so the tab reflects `attention`.
 * - Narrowing the policy (`"auto"` → `"sign-in-only"` or `"off"`, or
 *   `"sign-in-only"` → `"off"`) releases or re-checks locally-held requests
 *   not in `AutoApprove.holding`.
 */
export function createHeldPanePermissions(
	options: HeldPanePermissionsOptions,
): HeldPanePermissions {
	const held = new Map<string, HoldEntry>();
	const shown = new Set<string>();
	const seenAutoHolding = new Set<string>();
	let previousPolicy: AutoAnswerPolicy = "off";
	let disposed = false;

	function dropHold(permissionId: string): void {
		const entry = held.get(permissionId);
		if (!entry) return;
		clearTimeout(entry.timer);
		held.delete(permissionId);
	}

	function reveal(permissionId: string, expected: HoldEntry): void {
		if (disposed || held.get(permissionId) !== expected) return;
		dropHold(permissionId);
		shown.add(permissionId);
		options.onChange();
	}

	function sync(chats: Readonly<Record<string, ChatSummary>>): ReadonlySet<string> {
		if (disposed) return new Set();

		const pending = new Map<string, string>();
		for (const chat of Object.values(chats)) {
			for (const permissionId of chat.activity.pendingPermissionIds) {
				pending.set(permissionId, chat.id);
			}
		}

		for (const id of [...held.keys()]) {
			if (!pending.has(id)) dropHold(id);
		}
		for (const id of [...shown]) {
			if (!pending.has(id)) shown.delete(id);
		}
		for (const id of [...seenAutoHolding]) {
			if (!pending.has(id)) seenAutoHolding.delete(id);
		}

		const autoHolding = new Set(options.autoApproveHolding());
		for (const id of [...seenAutoHolding]) {
			if (!autoHolding.has(id)) {
				seenAutoHolding.delete(id);
				dropHold(id);
				shown.add(id);
			}
		}
		for (const id of autoHolding) {
			if (pending.has(id)) {
				seenAutoHolding.add(id);
				shown.delete(id);
			}
		}

		const policy = options.autoAnswerPolicy();
		if (policy === "off") {
			for (const id of [...held.keys()]) {
				if (!autoHolding.has(id)) {
					dropHold(id);
					shown.add(id);
				}
			}
		} else if (previousPolicy === "auto" && policy === "sign-in-only") {
			// Eligibility narrowed from all non-exempt tools to sign-in tools only:
			// drop local holds so each still-pending request is re-checked under the narrower policy.
			for (const id of [...held.keys()]) {
				if (!autoHolding.has(id)) dropHold(id);
			}
		}
		previousPolicy = policy;

		for (const [permissionId, chatId] of pending) {
			if (autoHolding.has(permissionId) || shown.has(permissionId) || held.has(permissionId)) {
				continue;
			}
			if (policy === "off") {
				shown.add(permissionId);
				continue;
			}
			const entry: HoldEntry = {
				timer: setTimeout(() => reveal(permissionId, entry), options.revealAfterMs),
			};
			held.set(permissionId, entry);
			void options.willAutoAnswer(chatId, permissionId).then(
				(willAnswer) => {
					if (!willAnswer) reveal(permissionId, entry);
				},
				() => {
					reveal(permissionId, entry);
				},
			);
		}

		const hidden = new Set<string>(held.keys());
		for (const id of autoHolding) {
			if (pending.has(id)) hidden.add(id);
		}
		return hidden;
	}

	function dispose(): void {
		disposed = true;
		for (const entry of held.values()) clearTimeout(entry.timer);
		held.clear();
		shown.clear();
		seenAutoHolding.clear();
	}

	return { sync, dispose };
}
