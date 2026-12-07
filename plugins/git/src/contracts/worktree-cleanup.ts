import { z } from "zod";

import { defineDomainObject, method } from "@kilo-desktop/kernel";

export const DEFAULT_WORKTREE_CLEANUP_DAYS = 7;
export const MIN_INACTIVE_WORKTREE_DAYS = 1;
export const MIN_ARCHIVED_WORKTREE_DAYS = 0;
export const MAX_WORKTREE_CLEANUP_DAYS = 365;

export const inactiveWorktreeDaysSchema = z
	.number()
	.int()
	.min(MIN_INACTIVE_WORKTREE_DAYS)
	.max(MAX_WORKTREE_CLEANUP_DAYS);

export const archivedWorktreeDaysSchema = z
	.number()
	.int()
	.min(MIN_ARCHIVED_WORKTREE_DAYS)
	.max(MAX_WORKTREE_CLEANUP_DAYS);

export const worktreeCleanupStateSchema = z.object({
	/** Remove managed worktrees whose pull request is merged and included in the default branch. */
	deleteMerged: z.boolean(),
	/** Remove managed worktrees whose sessions have been inactive for `inactiveDays`. */
	deleteInactive: z.boolean(),
	inactiveDays: inactiveWorktreeDaysSchema,
	/** Remove managed worktrees whose sessions have all been archived for `archivedDays`. */
	deleteArchived: z.boolean(),
	archivedDays: archivedWorktreeDaysSchema,
	/** Remove a session's managed worktree when the session is deleted and no other session uses it. */
	deleteOnSessionDelete: z.boolean(),
});
export type WorktreeCleanupState = z.output<typeof worktreeCleanupStateSchema>;

export const DEFAULT_WORKTREE_CLEANUP_STATE: WorktreeCleanupState = {
	deleteMerged: false,
	deleteInactive: false,
	inactiveDays: DEFAULT_WORKTREE_CLEANUP_DAYS,
	deleteArchived: false,
	archivedDays: DEFAULT_WORKTREE_CLEANUP_DAYS,
	deleteOnSessionDelete: false,
};

export const worktreeCleanupPatchSchema = z.object({
	deleteMerged: z.boolean().optional(),
	deleteInactive: z.boolean().optional(),
	inactiveDays: inactiveWorktreeDaysSchema.optional(),
	deleteArchived: z.boolean().optional(),
	archivedDays: archivedWorktreeDaysSchema.optional(),
	deleteOnSessionDelete: z.boolean().optional(),
});
export type WorktreeCleanupPatch = z.output<typeof worktreeCleanupPatchSchema>;

export const worktreeCleanupPreviewSchema = z.object({
	/** Eligible managed worktrees matching the proposed cleanup rules (before git cleanliness check). */
	matchCount: z.number().int().min(0),
});
export type WorktreeCleanupPreview = z.output<typeof worktreeCleanupPreviewSchema>;

/**
 * Settings → Cleanup → Worktrees: which automatic worktree cleanup rules apply
 * and how many days the inactivity and archived-session rules wait. The
 * `worktree-cleanup` service reads them in main.
 */
export const WorktreeCleanup = defineDomainObject({
	id: "kilo.git/worktree-cleanup",
	home: "main",
	description: "Which automatic worktree cleanup rules apply, and after how many days.",
	state: worktreeCleanupStateSchema,
	methods: {
		/** Merges any provided fields over the saved worktree cleanup settings. */
		update: method(worktreeCleanupPatchSchema, worktreeCleanupStateSchema),
		/** Counts eligible worktrees matching a proposed settings patch without saving or touching git. */
		preview: method(worktreeCleanupPatchSchema, worktreeCleanupPreviewSchema),
	},
});
