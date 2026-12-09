import { TriangleAlertIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState, useSyncExternalStore } from "react";

import type { Contribution } from "@kilo-desktop/kernel";
import { RenderContribution, useExtensions } from "@kilo-desktop/kernel/web";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@kilo-desktop/ui/components/alert-dialog";
import { Button } from "@kilo-desktop/ui/components/button";
import {
	FieldContent,
	FieldDescription,
	FieldError,
	FieldLegend,
	FieldSet,
} from "@kilo-desktop/ui/components/field";
import { SettingsPageHeader } from "@kilo-desktop/ui/components/settings-page-header";

import {
	CleanupSection,
	type CleanupSectionDraft,
	type CleanupSectionFormHandle,
	type CleanupSectionImpact,
	type CleanupSectionProps,
} from "../../contracts";

const sectionQaId = (key: string) => `cleanup-section-${key.replace("/", "-")}`;
const BAR_EASE = [0.23, 1, 0.32, 1] as const;

interface FormSummary {
	readonly dirty: boolean;
	readonly valid: boolean;
}

class CleanupFormStore {
	readonly #drafts = new Map<string, CleanupSectionDraft>();
	readonly #handles = new Map<string, CleanupSectionFormHandle>();
	readonly #listeners = new Set<() => void>();
	#summary: FormSummary = { dirty: false, valid: true };

	handleFor(key: string): CleanupSectionFormHandle {
		let handle = this.#handles.get(key);
		if (!handle) {
			handle = { setDraft: (draft) => this.#setDraft(key, draft) };
			this.#handles.set(key, handle);
		}
		return handle;
	}

	dirtyDrafts(): CleanupSectionDraft[] {
		return Array.from(this.#drafts.values()).filter((entry) => entry.dirty);
	}

	discardAll(): void {
		for (const entry of this.dirtyDrafts()) entry.discard();
	}

	subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => {
			this.#listeners.delete(listener);
		};
	};

	getSnapshot = (): FormSummary => this.#summary;

	#setDraft(key: string, draft: CleanupSectionDraft | null): void {
		if (draft === null) this.#drafts.delete(key);
		else this.#drafts.set(key, draft);
		const entries = Array.from(this.#drafts.values());
		const dirty = entries.some((entry) => entry.dirty);
		const valid = entries.every((entry) => !entry.dirty || entry.valid);
		if (dirty === this.#summary.dirty && valid === this.#summary.valid) return;
		this.#summary = { dirty, valid };
		for (const listener of this.#listeners) listener();
	}
}

function formatImpactList(impacts: readonly CleanupSectionImpact[]): string {
	const parts = impacts.map(
		({ count, singular, plural }) => `${count} existing ${count === 1 ? singular : plural}`,
	);
	if (parts.length <= 1) return parts[0] ?? "";
	if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
	return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

async function runSave(
	store: CleanupFormStore,
	callbacks: {
		readonly onStart: () => void;
		readonly onConfirm: (impacts: readonly CleanupSectionImpact[]) => void;
		readonly onError: (message: string) => void;
		readonly onDone: () => void;
	},
): Promise<void> {
	const dirtyDrafts = store.dirtyDrafts();
	if (dirtyDrafts.length === 0) return;
	callbacks.onStart();
	try {
		const previews = await Promise.all(
			dirtyDrafts.map((entry) => entry.previewDelete?.() ?? Promise.resolve(null)),
		);
		const impacts = previews.filter(
			(impact): impact is CleanupSectionImpact => impact !== null && impact.count > 0,
		);
		if (impacts.length > 0) {
			callbacks.onConfirm(impacts);
			return;
		}
		await Promise.all(dirtyDrafts.map((entry) => entry.save()));
	} catch (caught: unknown) {
		callbacks.onError(caught instanceof Error ? caught.message : String(caught));
	} finally {
		callbacks.onDone();
	}
}

async function runCommit(
	store: CleanupFormStore,
	callbacks: {
		readonly onStart: () => void;
		readonly onError: (message: string) => void;
		readonly onDone: () => void;
	},
): Promise<void> {
	const dirtyDrafts = store.dirtyDrafts();
	if (dirtyDrafts.length === 0) return;
	callbacks.onStart();
	try {
		await Promise.all(dirtyDrafts.map((entry) => entry.save()));
	} catch (caught: unknown) {
		callbacks.onError(caught instanceof Error ? caught.message : String(caught));
	} finally {
		callbacks.onDone();
	}
}

function CleanupSectionSlot({
	section,
	form,
}: {
	readonly section: Contribution<typeof CleanupSection>;
	readonly form: CleanupSectionFormHandle;
}) {
	const id = sectionQaId(section.key);
	const headingId = `${id}-heading`;
	const props: CleanupSectionProps = { form };
	return (
		<FieldSet className="min-w-0" aria-labelledby={headingId} data-qa-id={id}>
			<FieldContent>
				<FieldLegend id={headingId} variant="label" className="mb-0">
					{section.metadata.title}
				</FieldLegend>
				{section.metadata.description ? (
					<FieldDescription>{section.metadata.description}</FieldDescription>
				) : null}
			</FieldContent>
			<RenderContribution contribution={section} props={props} />
		</FieldSet>
	);
}

/**
 * Settings → Cleanup: renders each `kilo.work-sessions/cleanup-section`
 * contribution (Sessions from kilo.work-sessions, Worktrees from kilo.git)
 * under its heading, coordinated by one shared sticky Save / Discard bar.
 */
export function CleanupSettings() {
	const sections = useExtensions(CleanupSection).filter(
		(section) => section.implementation !== undefined,
	);
	const [store] = useState(() => new CleanupFormStore());
	const summary = useSyncExternalStore(store.subscribe, store.getSnapshot);
	const reduceMotion = useReducedMotion() ?? false;
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [confirmImpacts, setConfirmImpacts] = useState<readonly CleanupSectionImpact[] | null>(
		null,
	);

	const handleSave = () => {
		if (saving || !summary.dirty || !summary.valid) return;
		void runSave(store, {
			onStart: () => {
				setSaving(true);
				setError(null);
			},
			onConfirm: (impacts) => setConfirmImpacts(impacts),
			onError: (message) => setError(message),
			onDone: () => setSaving(false),
		});
	};

	const handleDiscard = () => {
		setError(null);
		setConfirmImpacts(null);
		store.discardAll();
	};

	const acceptConfirm = () => {
		setConfirmImpacts(null);
		void runCommit(store, {
			onStart: () => {
				setSaving(true);
				setError(null);
			},
			onError: (message) => setError(message),
			onDone: () => setSaving(false),
		});
	};

	return (
		<div className="flex min-w-0 flex-col gap-6" data-qa-id="cleanup-settings">
			<SettingsPageHeader />
			{sections.map((section) => (
				<CleanupSectionSlot
					key={section.key}
					section={section}
					form={store.handleFor(section.key)}
				/>
			))}
			{error ? <FieldError className="text-sm">{error}</FieldError> : null}
			<AnimatePresence initial={false}>
				{summary.dirty ? (
					<motion.div
						key="cleanup-save-bar"
						initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
						animate={{
							opacity: 1,
							y: 0,
							scale: 1,
							transition: { duration: reduceMotion ? 0.15 : 0.2, ease: BAR_EASE },
						}}
						exit={
							reduceMotion
								? { opacity: 0, transition: { duration: 0.15, ease: BAR_EASE } }
								: {
										opacity: 0,
										y: 12,
										scale: 0.98,
										transition: { duration: 0.15, ease: BAR_EASE },
									}
						}
						className="bg-card border-warning/40 sticky bottom-0 z-10 overflow-hidden rounded-lg border shadow-sm"
						data-qa-id="cleanup-save-bar"
					>
						<div className="bg-warning/10 flex items-center justify-between gap-4 px-4 py-3">
							<div className="flex min-w-0 items-start gap-2.5">
								<TriangleAlertIcon
									className="text-warning mt-0.5 size-4 shrink-0"
									aria-hidden="true"
								/>
								<div className="min-w-0">
									<p className="text-warning-foreground text-sm font-medium">
										Changes not yet applied
									</p>
									<p className="text-muted-foreground text-xs">
										Applying immediately runs cleanup on matching sessions and worktrees.
									</p>
								</div>
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={saving}
									onClick={handleDiscard}
									data-qa-id="cleanup-discard"
								>
									Discard
								</Button>
								<Button
									type="button"
									size="sm"
									disabled={!summary.valid || saving}
									onClick={handleSave}
									data-qa-id="cleanup-save"
								>
									{saving ? "Applying…" : "Apply"}
								</Button>
							</div>
						</div>
					</motion.div>
				) : null}
			</AnimatePresence>

			<AlertDialog
				open={confirmImpacts !== null}
				onOpenChange={(open) => {
					if (!open) setConfirmImpacts(null);
				}}
			>
				<AlertDialogContent data-qa-id="cleanup-save-confirm">
					<AlertDialogHeader>
						<AlertDialogTitle>Apply cleanup changes?</AlertDialogTitle>
						<AlertDialogDescription>
							{confirmImpacts
								? `${formatImpactList(confirmImpacts)} currently match your deletion rules and will be permanently deleted (worktrees with uncommitted changes are skipped).`
								: null}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel data-qa-id="cleanup-save-cancel">Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							data-qa-id="cleanup-save-accept"
							onClick={acceptConfirm}
						>
							Apply and delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
