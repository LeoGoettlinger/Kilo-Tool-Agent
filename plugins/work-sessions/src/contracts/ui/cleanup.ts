import type { ComponentType } from "react";
import { z } from "zod";

import { defineExtensionPoint, implementation } from "@kilo-desktop/kernel";

/** Count of existing items a section's unsaved destructive changes would remove. */
export interface CleanupSectionImpact {
	readonly singular: string;
	readonly plural: string;
	readonly count: number;
}

/**
 * Draft controller registered by a `CleanupSection` with the Cleanup page's
 * shared Save / Discard bar.
 */
export interface CleanupSectionDraft {
	/** True while the section has unsaved edits. */
	readonly dirty: boolean;
	/** False while any field in the section has a validation error (disables Save). */
	readonly valid: boolean;
	/** Optional live count of existing items matching unsaved deletion rules. */
	previewDelete?(): Promise<CleanupSectionImpact | null>;
	/** Persists this section's unsaved edits. */
	save(): Promise<void>;
	/** Reverts this section back to its saved values. */
	discard(): void;
}

/** Per-section handle into the Cleanup page's shared Save / Discard store. */
export interface CleanupSectionFormHandle {
	setDraft(draft: CleanupSectionDraft | null): void;
}

export interface CleanupSectionProps {
	/** Handle for updating this section's draft state in the shared Save / Discard bar. */
	readonly form?: CleanupSectionFormHandle;
}

/**
 * A section on the Settings → Cleanup page, ordered by priority (highest first).
 * kilo.work-sessions ships its own Sessions section (automatic archiving/deletion)
 * through here; kilo.git contributes the Worktrees section.
 */
export const CleanupSection = defineExtensionPoint({
	id: "kilo.work-sessions/cleanup-section",
	kind: "additive",
	description: "A section on the Cleanup settings page.",
	metadata: z.object({
		title: z.string().min(1),
		description: z.string().optional(),
	}),
	implementation: implementation<ComponentType<CleanupSectionProps>>("renderer"),
});
