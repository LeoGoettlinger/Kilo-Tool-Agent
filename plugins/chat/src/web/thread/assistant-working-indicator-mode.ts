type StatusPart = {
	type: string;
	status?: { type: string } | undefined;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;

/**
 * True when a tool call or reasoning part is still running, so the activity
 * subgroup already shows live status (Delegating, Thinking, Running bash).
 */
export function messageHasInFlightActivity(parts: readonly StatusPart[]): boolean {
	return parts.some(
		(part) =>
			(part.type === "tool-call" || part.type === "reasoning") &&
			(part.status?.type === "running" || part.status?.type === "requires-action"),
	);
}

/**
 * The assistant-ui projection marks the last text part "running" for as long
 * as the message runs, so it cannot tell streaming text from a finished
 * paragraph. The raw OpenCode parts (message.metadata.custom.opencode.parts)
 * can: a text part gets `time.end` once the model stops emitting it.
 */
export function openCodeTextIsStreaming(rawParts: unknown): boolean {
	if (!Array.isArray(rawParts)) return false;
	return rawParts.some((part) => {
		const record = asRecord(part);
		if (record?.type !== "text" || record.synthetic === true) return false;
		const time = asRecord(record.time);
		return typeof time?.start === "number" && time.end == null;
	});
}

/**
 * GroupedParts shows "Considering next steps" only when the running turn is
 * idle between steps. Hide it while the run is blocked on the user
 * (question such as the plan follow-up, or permission), while reply text is
 * visibly streaming, while subagents own the work, or when a tool / subgroup
 * already owns the live status row.
 */
export function assistantWorkingIndicatorMode({
	pendingUserInteractions,
	hasInFlightActivity,
	isStreamingText,
	hasActiveSubagents,
}: {
	pendingUserInteractions: number;
	hasInFlightActivity: boolean;
	isStreamingText: boolean;
	hasActiveSubagents: boolean;
}): "never" | "no-text" {
	if (pendingUserInteractions > 0 || hasInFlightActivity || isStreamingText || hasActiveSubagents) {
		return "never";
	}
	return "no-text";
}
