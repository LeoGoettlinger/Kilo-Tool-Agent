import { useEffect, useState } from "react";

import { useDomainObject, useDomainObjectState } from "@kilo-desktop/kernel/web";
import type { CleanupSectionProps } from "@kilo-desktop/plugin-work-sessions/contracts";
import { FieldError } from "@kilo-desktop/ui/components/field";
import { Input } from "@kilo-desktop/ui/components/input";
import { SettingsTarget } from "@kilo-desktop/ui/components/settings-page-header";
import { SummaryCard } from "@kilo-desktop/ui/components/summary-card";
import { Switch } from "@kilo-desktop/ui/components/switch";

import {
	DEFAULT_WORKTREE_CLEANUP_STATE,
	MAX_WORKTREE_CLEANUP_DAYS,
	MIN_ARCHIVED_WORKTREE_DAYS,
	MIN_INACTIVE_WORKTREE_DAYS,
	WorktreeCleanup,
	type WorktreeCleanupPatch,
	type WorktreeCleanupState,
} from "../../contracts";

interface WorktreesDraft {
	readonly deleteMerged: boolean;
	readonly deleteOnSessionDelete: boolean;
	readonly deleteArchived: boolean;
	readonly archivedDaysText: string;
	readonly deleteInactive: boolean;
	readonly inactiveDaysText: string;
}

const selectState = (state: WorktreeCleanupState): WorktreeCleanupState => state;

/** Grouped card matching the other settings pages, with a nested reveal panel under active rules. */
const CARD = "bg-card min-w-0 overflow-hidden rounded-lg border";
const OPTIONS = "border-border bg-background/60 border-t py-1";

function parseDays(value: string, min: number, max: number): number | null {
	const trimmed = value.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const parsed = Number(trimmed);
	if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
	return parsed;
}

function seedDraft(state: WorktreeCleanupState): WorktreesDraft {
	return {
		deleteMerged: state.deleteMerged,
		deleteOnSessionDelete: state.deleteOnSessionDelete,
		deleteArchived: state.deleteArchived,
		archivedDaysText: String(state.archivedDays),
		deleteInactive: state.deleteInactive,
		inactiveDaysText: String(state.inactiveDays),
	};
}

function evaluateDraft(draft: WorktreesDraft, state: WorktreeCleanupState) {
	const parsedArchivedDays = parseDays(
		draft.archivedDaysText,
		MIN_ARCHIVED_WORKTREE_DAYS,
		MAX_WORKTREE_CLEANUP_DAYS,
	);
	const parsedInactiveDays = parseDays(
		draft.inactiveDaysText,
		MIN_INACTIVE_WORKTREE_DAYS,
		MAX_WORKTREE_CLEANUP_DAYS,
	);
	const archivedValid = !draft.deleteArchived || parsedArchivedDays !== null;
	const inactiveValid = !draft.deleteInactive || parsedInactiveDays !== null;
	const valid = archivedValid && inactiveValid;

	const dirty =
		draft.deleteMerged !== state.deleteMerged ||
		draft.deleteOnSessionDelete !== state.deleteOnSessionDelete ||
		draft.deleteArchived !== state.deleteArchived ||
		draft.deleteInactive !== state.deleteInactive ||
		(draft.deleteArchived &&
			(parsedArchivedDays !== state.archivedDays ||
				draft.archivedDaysText.trim() !== String(state.archivedDays))) ||
		(draft.deleteInactive &&
			(parsedInactiveDays !== state.inactiveDays ||
				draft.inactiveDaysText.trim() !== String(state.inactiveDays)));

	const patch: {
		deleteMerged?: boolean;
		deleteOnSessionDelete?: boolean;
		deleteArchived?: boolean;
		archivedDays?: number;
		deleteInactive?: boolean;
		inactiveDays?: number;
	} = {};
	if (draft.deleteMerged !== state.deleteMerged) patch.deleteMerged = draft.deleteMerged;
	if (draft.deleteOnSessionDelete !== state.deleteOnSessionDelete) {
		patch.deleteOnSessionDelete = draft.deleteOnSessionDelete;
	}
	if (draft.deleteArchived !== state.deleteArchived) patch.deleteArchived = draft.deleteArchived;
	if (
		draft.deleteArchived &&
		parsedArchivedDays !== null &&
		parsedArchivedDays !== state.archivedDays
	) {
		patch.archivedDays = parsedArchivedDays;
	}
	if (draft.deleteInactive !== state.deleteInactive) patch.deleteInactive = draft.deleteInactive;
	if (
		draft.deleteInactive &&
		parsedInactiveDays !== null &&
		parsedInactiveDays !== state.inactiveDays
	) {
		patch.inactiveDays = parsedInactiveDays;
	}

	const hasSweepRule = draft.deleteMerged || draft.deleteArchived || draft.deleteInactive;
	return { dirty, valid, patch: patch as WorktreeCleanupPatch, hasSweepRule };
}

function RuleRow({
	id,
	setting,
	title,
	description,
	checked,
	disabled,
	onChange,
}: {
	readonly id: string;
	readonly setting: string;
	readonly title: string;
	readonly description: string;
	readonly checked: boolean;
	readonly disabled: boolean;
	readonly onChange: (checked: boolean) => void;
}) {
	return (
		<SettingsTarget setting={setting}>
			<SummaryCard.Row>
				<SummaryCard.Content>
					<SummaryCard.Title>
						<label htmlFor={id}>{title}</label>
					</SummaryCard.Title>
					<SummaryCard.Description>{description}</SummaryCard.Description>
				</SummaryCard.Content>
				<SummaryCard.Actions>
					<Switch
						id={id}
						checked={checked}
						disabled={disabled}
						onCheckedChange={onChange}
						aria-label={title}
						data-qa-id={id}
					/>
				</SummaryCard.Actions>
			</SummaryCard.Row>
		</SettingsTarget>
	);
}

function DaysRow({
	value,
	valid,
	min,
	max,
	label,
	description,
	qaId,
	onChange,
}: {
	readonly value: string;
	readonly valid: boolean;
	readonly min: number;
	readonly max: number;
	readonly label: string;
	readonly description: string;
	readonly qaId: string;
	readonly onChange: (value: string) => void;
}) {
	return (
		<div>
			<SummaryCard.Row>
				<SummaryCard.Content>
					<SummaryCard.Title>
						<label htmlFor={qaId}>{label}</label>
					</SummaryCard.Title>
					<SummaryCard.Description>{description}</SummaryCard.Description>
				</SummaryCard.Content>
				<SummaryCard.Actions>
					<div className="flex items-center gap-2">
						<Input
							id={qaId}
							type="number"
							inputMode="numeric"
							min={min}
							max={max}
							step={1}
							value={value}
							onChange={(event) => onChange(event.target.value)}
							aria-invalid={!valid}
							data-qa-id={qaId}
							className="h-7 w-20 text-sm"
						/>
						<span className="text-muted-foreground text-sm">days</span>
					</div>
				</SummaryCard.Actions>
			</SummaryCard.Row>
			{valid ? null : (
				<FieldError className="px-3 pb-3 text-sm">
					Enter a whole number of days from {min} to {max}.
				</FieldError>
			)}
		</div>
	);
}

/**
 * Settings → Cleanup → Worktrees: edits are staged locally and saved together
 * via the Cleanup page's shared Save / Discard bar.
 */
export function WorktreeCleanupSettings({ form }: CleanupSectionProps) {
	const worktreeCleanup = useDomainObject(WorktreeCleanup);
	const state = useDomainObjectState(WorktreeCleanup, selectState);
	const [draft, setDraft] = useState<WorktreesDraft | null>(null);

	useEffect(() => () => form?.setDraft(null), [form]);

	const saved = state ?? DEFAULT_WORKTREE_CLEANUP_STATE;
	const disabled = !state;
	const current = draft ?? seedDraft(saved);

	const archivedValid =
		!current.deleteArchived ||
		parseDays(current.archivedDaysText, MIN_ARCHIVED_WORKTREE_DAYS, MAX_WORKTREE_CLEANUP_DAYS) !==
			null;
	const inactiveValid =
		!current.deleteInactive ||
		parseDays(current.inactiveDaysText, MIN_INACTIVE_WORKTREE_DAYS, MAX_WORKTREE_CLEANUP_DAYS) !==
			null;

	const clearDraft = () => {
		setDraft(null);
		form?.setDraft(null);
	};

	const edit = (mutate: (base: WorktreesDraft) => WorktreesDraft) => {
		if (!state) return;
		const next = mutate(draft ?? seedDraft(state));
		const evaluated = evaluateDraft(next, state);
		if (!evaluated.dirty) {
			clearDraft();
			return;
		}
		setDraft(next);
		form?.setDraft({
			dirty: true,
			valid: evaluated.valid,
			previewDelete: async () => {
				if (!evaluated.valid || !evaluated.hasSweepRule || !worktreeCleanup) return null;
				const preview = await worktreeCleanup.methods.preview(evaluated.patch);
				return preview.matchCount > 0
					? { singular: "worktree", plural: "worktrees", count: preview.matchCount }
					: null;
			},
			save: async () => {
				if (!evaluated.valid || !worktreeCleanup) return;
				await worktreeCleanup.methods.update(evaluated.patch);
				clearDraft();
			},
			discard: clearDraft,
		});
	};

	return (
		<div className="flex min-w-0 flex-col gap-3" data-qa-id="worktree-cleanup-settings">
			<div className={CARD}>
				<div className="divide-border divide-y">
					<div>
						<RuleRow
							id="worktree-cleanup-delete-merged"
							setting="kilo.git/worktree-delete-merged"
							title="Delete merged worktrees"
							description="Clean up a worktree once its pull request has merged into the default branch."
							checked={current.deleteMerged}
							disabled={disabled}
							onChange={(deleteMerged) => edit((base) => ({ ...base, deleteMerged }))}
						/>
					</div>

					<div>
						<RuleRow
							id="worktree-cleanup-delete-on-session-delete"
							setting="kilo.git/worktree-delete-on-session-delete"
							title="Delete worktrees for deleted sessions"
							description="Clean up a worktree as soon as its session is deleted."
							checked={current.deleteOnSessionDelete}
							disabled={disabled}
							onChange={(deleteOnSessionDelete) =>
								edit((base) => ({ ...base, deleteOnSessionDelete }))
							}
						/>
					</div>

					<div>
						<RuleRow
							id="worktree-cleanup-delete-archived"
							setting="kilo.git/worktree-delete-archived"
							title="Delete worktrees for archived sessions"
							description="Clean up worktrees after their sessions are archived."
							checked={current.deleteArchived}
							disabled={disabled}
							onChange={(deleteArchived) => edit((base) => ({ ...base, deleteArchived }))}
						/>
						{current.deleteArchived ? (
							<div className={OPTIONS} data-qa-id="worktree-cleanup-delete-archived-options">
								<DaysRow
									value={current.archivedDaysText}
									valid={archivedValid}
									min={MIN_ARCHIVED_WORKTREE_DAYS}
									max={MAX_WORKTREE_CLEANUP_DAYS}
									label="Delete after"
									description="Days after archiving. Set to 0 to delete immediately."
									qaId="worktree-cleanup-archived-days"
									onChange={(archivedDaysText) => edit((base) => ({ ...base, archivedDaysText }))}
								/>
							</div>
						) : null}
					</div>

					<div>
						<RuleRow
							id="worktree-cleanup-delete-inactive"
							setting="kilo.git/worktree-delete-inactive"
							title="Delete inactive worktrees"
							description="Clean up worktrees from inactive sessions."
							checked={current.deleteInactive}
							disabled={disabled}
							onChange={(deleteInactive) => edit((base) => ({ ...base, deleteInactive }))}
						/>
						{current.deleteInactive ? (
							<div className={OPTIONS} data-qa-id="worktree-cleanup-delete-inactive-options">
								<DaysRow
									value={current.inactiveDaysText}
									valid={inactiveValid}
									min={MIN_INACTIVE_WORKTREE_DAYS}
									max={MAX_WORKTREE_CLEANUP_DAYS}
									label="Delete after"
									description="Days without activity."
									qaId="worktree-cleanup-inactive-days"
									onChange={(inactiveDaysText) => edit((base) => ({ ...base, inactiveDaysText }))}
								/>
							</div>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
