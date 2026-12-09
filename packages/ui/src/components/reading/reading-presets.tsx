import { useEffect, useState, type FormEvent, type RefObject } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { CheckIcon, ChevronDownIcon, PencilIcon, Trash2Icon } from "lucide-react";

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
import { Input } from "@kilo-desktop/ui/components/input";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import {
	READING_PRESET_LIMIT,
	READING_PRESET_NAME_MAX,
	activeReadingPreset,
	hasUnsavedReadingChanges,
	normalizePresetName,
	presetNameTaken,
	type ReadingPreset,
	type ReadingPresetsState,
} from "@kilo-desktop/ui/lib/reading/presets";
import type { ReadingSettings } from "@kilo-desktop/ui/lib/reading/settings";
import { cn } from "@kilo-desktop/ui/lib/utils";
import type { ResolvedColorScheme } from "@kilo-desktop/ui/themes/theme-tokens";

import { useFocusLayer, useFocusPortalContainer } from "./focus-context";

/**
 * Saved reading presets as the Aa control shows them. The host owns the
 * presets (`kilo.shell/reading-presets`) and works out `unsaved`; every action
 * answers a promise so inline forms can surface validation or write errors.
 */
export interface ReadingPresetsControl {
	readonly state: ReadingPresetsState;
	/** Whether the live settings differ from the active preset (or defaults when none is active). */
	readonly unsaved: boolean;
	readonly apply: (id: string | null) => Promise<unknown>;
	readonly save: (name: string) => Promise<unknown>;
	readonly update: (id: string) => Promise<unknown>;
	readonly rename: (id: string, name: string) => Promise<unknown>;
	readonly remove: (id: string) => Promise<unknown>;
	readonly reportFailure: (error?: unknown) => void;
}

/** The `kilo.shell/reading-presets` methods, as a window holds them. */
export interface ReadingPresetsMethods {
	readonly save: (input: {
		name: string;
		fallbackBackground?: ResolvedColorScheme;
	}) => Promise<ReadingPreset>;
	readonly apply: (input: { id: string | null }) => Promise<unknown>;
	readonly update: (input: { id: string }) => Promise<unknown>;
	readonly rename: (input: { id: string; name: string }) => Promise<unknown>;
	readonly remove: (input: { id: string }) => Promise<unknown>;
}

/**
 * Builds the `ReadingPresetsControl` passed to `ReadingControl` over the
 * `kilo.shell/reading-presets` domain object.
 */
export function readingPresetsControl({
	state,
	methods,
	live,
	appMode,
	onSaved,
	onFailed,
}: {
	state: ReadingPresetsState;
	methods: ReadingPresetsMethods;
	live: ReadingSettings;
	appMode: ResolvedColorScheme;
	onSaved?: (preset: ReadingPreset) => void;
	onFailed?: () => void;
}): ReadingPresetsControl {
	return {
		state,
		unsaved: hasUnsavedReadingChanges(live, state, appMode),
		apply: (id) => methods.apply({ id }),
		save: async (name) => {
			const preset = await methods.save({ name, fallbackBackground: appMode });
			onSaved?.(preset);
			return preset;
		},
		update: (id) => methods.update({ id }),
		rename: (id, name) => methods.rename({ id, name }),
		remove: (id) => methods.remove({ id }),
		reportFailure: () => onFailed?.(),
	};
}

/** The toast title confirming a save. */
export function readingPresetSavedTitle(preset: ReadingPreset): string {
	return `Saved “${preset.name}”`;
}

export interface ReadingPresetsHeaderProps {
	readonly presets: ReadingPresetsControl;
	readonly qaId?: string;
	readonly innerEscapeRef?: RefObject<(() => boolean) | null>;
	readonly modalOpenRef?: RefObject<boolean>;
}

const errorReason = (error: unknown) =>
	error instanceof Error && error.message ? error.message : "Could not save reading preset.";

/**
 * Top bar of the Reading settings popover:
 * - Presets dropdown (`Presets v` or `<ActiveName> v` with unsaved dot `•`),
 *   supporting switching, inline rename via pencil icon, and confirmed delete.
 * - Right-side action: `Save`, or in-place `Create new` (plain text) + `Update`
 *   (boxed button) whenever an active preset is tweaked, or in-place
 *   `[Preset name] [Save]` input when creating a new preset.
 */
export function ReadingPresetsHeader({
	presets,
	qaId = "reading",
	innerEscapeRef,
	modalOpenRef,
}: ReadingPresetsHeaderProps) {
	const [menuOpen, setMenuOpen] = useState(false);
	const [creating, setCreating] = useState(false);
	const [draftName, setDraftName] = useState("");
	const [createError, setCreateError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [renameDraft, setRenameDraft] = useState("");
	const [renameError, setRenameError] = useState<string | null>(null);

	const [deleting, setDeleting] = useState<ReadingPreset | null>(null);

	const container = useFocusPortalContainer();
	const active = activeReadingPreset(presets.state);
	const canAddMore = presets.state.presets.length < READING_PRESET_LIMIT;

	useFocusLayer(menuOpen || creating || deleting !== null);

	const escapeHandler = useLatestRef(() => {
		if (deleting !== null) return true;
		if (renamingId !== null) {
			setRenamingId(null);
			setRenameError(null);
			return true;
		}
		if (menuOpen) {
			setMenuOpen(false);
			return true;
		}
		if (creating) {
			setCreating(false);
			setDraftName("");
			setCreateError(null);
			return true;
		}
		return false;
	});

	useEffect(() => {
		if (!innerEscapeRef) return;
		innerEscapeRef.current = () => escapeHandler.current();
		return () => {
			innerEscapeRef.current = null;
		};
	}, [escapeHandler, innerEscapeRef]);

	const setDeletingWithNotify = (next: ReadingPreset | null) => {
		setDeleting(next);
		if (modalOpenRef) modalOpenRef.current = next !== null;
	};

	const run = (work: () => Promise<unknown>) => {
		void work().catch(presets.reportFailure);
	};

	const startCreate = () => {
		setDraftName("");
		setCreateError(null);
		setCreating(true);
	};

	const cancelCreate = () => {
		setCreating(false);
		setDraftName("");
		setCreateError(null);
	};

	const normalizedNewName = normalizePresetName(draftName);
	const duplicateNewName =
		normalizedNewName !== null && presetNameTaken(presets.state.presets, normalizedNewName);
	const canSubmitCreate = normalizedNewName !== null && !duplicateNewName && !busy;

	const handleCreateSubmit = (event: FormEvent) => {
		event.preventDefault();
		if (!canSubmitCreate || !normalizedNewName) return;
		setBusy(true);
		setCreateError(null);
		void presets.save(normalizedNewName).then(
			() => {
				setBusy(false);
				setCreating(false);
				setDraftName("");
			},
			(failure: unknown) => {
				setBusy(false);
				setCreateError(errorReason(failure));
			},
		);
	};

	const startRename = (preset: ReadingPreset) => {
		setRenamingId(preset.id);
		setRenameDraft(preset.name);
		setRenameError(null);
	};

	const cancelRename = () => {
		setRenamingId(null);
		setRenameDraft("");
		setRenameError(null);
	};

	const normalizedRename = normalizePresetName(renameDraft);
	const duplicateRename =
		renamingId !== null &&
		normalizedRename !== null &&
		presetNameTaken(presets.state.presets, normalizedRename, renamingId);
	const canSubmitRename = normalizedRename !== null && !duplicateRename && !busy;

	const handleRenameSubmit = (event: FormEvent, preset: ReadingPreset) => {
		event.preventDefault();
		if (!canSubmitRename || !normalizedRename) return;
		if (normalizedRename === preset.name) {
			cancelRename();
			return;
		}
		setBusy(true);
		setRenameError(null);
		void presets.rename(preset.id, normalizedRename).then(
			() => {
				setBusy(false);
				cancelRename();
			},
			(failure: unknown) => {
				setBusy(false);
				setRenameError(errorReason(failure));
			},
		);
	};

	return (
		<>
			<div className="border-border-subtle border-b px-3.5 py-2.5">
				{creating ? (
					<form onSubmit={handleCreateSubmit} className="flex flex-col gap-1.5">
						<div className="flex items-center gap-2">
							<Input
								autoFocus
								aria-label="Preset name"
								placeholder="Preset name"
								data-qa-id={`${qaId}-preset-name`}
								value={draftName}
								maxLength={READING_PRESET_NAME_MAX}
								onChange={(event) => {
									setDraftName(event.target.value);
									if (createError) setCreateError(null);
								}}
								onKeyDown={(event) => {
									if (event.key === "Escape") {
										event.preventDefault();
										event.stopPropagation();
										cancelCreate();
									}
								}}
								className="h-7 flex-1 text-xs"
							/>
							<Button
								type="submit"
								size="sm"
								data-qa-id={`${qaId}-preset-save-confirm`}
								disabled={!canSubmitCreate}
								className="h-7 px-3 text-xs"
							>
								Save
							</Button>
						</div>
						{duplicateNewName || createError ? (
							<p
								role="alert"
								data-qa-id={`${qaId}-preset-error`}
								className="text-destructive text-[11px]"
							>
								{duplicateNewName ? "A preset with this name already exists." : createError}
							</p>
						) : null}
					</form>
				) : (
					<div className="flex min-h-7 items-center justify-between gap-2">
						<PopoverPrimitive.Root
							open={menuOpen}
							onOpenChange={(next, details) => {
								if (!next && details.reason === "escape-key" && renamingId !== null) {
									details.cancel();
									cancelRename();
									return;
								}
								setMenuOpen(next);
								if (!next) cancelRename();
							}}
						>
							<PopoverPrimitive.Trigger
								aria-label="Reading presets"
								data-qa-id={`${qaId}-presets-trigger`}
								className="bg-muted/50 hover:bg-muted text-foreground focus-visible:ring-ring/50 flex h-7 max-w-[160px] min-w-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2"
							>
								<span className="truncate">{active ? active.name : "Presets"}</span>
								{active && presets.unsaved ? (
									<span
										aria-label="Unsaved reading changes"
										data-qa-id={`${qaId}-presets-unsaved`}
										className="bg-primary size-1.5 shrink-0 rounded-full"
									/>
								) : null}
								<ChevronDownIcon
									aria-hidden="true"
									className="text-muted-foreground size-3.5 shrink-0"
								/>
							</PopoverPrimitive.Trigger>
							<PopoverPrimitive.Portal container={container ?? undefined}>
								<PopoverPrimitive.Positioner
									align="start"
									side="bottom"
									sideOffset={6}
									className="isolate z-50"
								>
									<PopoverPrimitive.Popup
										role="menu"
										aria-label="Saved reading presets"
										data-qa-id={`${qaId}-presets-menu`}
										className={cn(
											"bg-popover text-popover-foreground inset-ring-foreground/10 flex w-60 origin-(--transform-origin) flex-col gap-0.5 rounded-lg p-1 text-xs shadow-md inset-ring outline-hidden",
											"data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
										)}
									>
										{presets.state.presets.length === 0 ? (
											<div
												role="menuitem"
												aria-disabled="true"
												className="text-muted-foreground px-2.5 py-2 text-xs"
											>
												No presets saved yet
											</div>
										) : (
											presets.state.presets.map((preset) => {
												const isActive = preset.id === active?.id;
												if (renamingId === preset.id) {
													return (
														<form
															key={preset.id}
															onSubmit={(event) => handleRenameSubmit(event, preset)}
															data-qa-id={`${qaId}-preset-rename-row-${preset.id}`}
															className="flex flex-col gap-1 p-1"
														>
															<div className="flex items-center gap-1">
																<Input
																	autoFocus
																	aria-label={`New name for ${preset.name}`}
																	data-qa-id={`${qaId}-preset-rename-input`}
																	value={renameDraft}
																	maxLength={READING_PRESET_NAME_MAX}
																	onChange={(event) => {
																		setRenameDraft(event.target.value);
																		if (renameError) setRenameError(null);
																	}}
																	onKeyDown={(event) => {
																		if (event.key === "Escape") {
																			event.preventDefault();
																			event.stopPropagation();
																			cancelRename();
																		}
																	}}
																	className="h-7 flex-1 text-xs"
																/>
																<Button
																	type="submit"
																	size="xs"
																	data-qa-id={`${qaId}-preset-rename-save`}
																	disabled={!canSubmitRename}
																>
																	Save
																</Button>
															</div>
															{duplicateRename || renameError ? (
																<p role="alert" className="text-destructive px-1 text-[11px]">
																	{duplicateRename
																		? "A preset with this name already exists."
																		: renameError}
																</p>
															) : null}
														</form>
													);
												}
												return (
													<div
														key={preset.id}
														data-qa-id={`${qaId}-preset-row-${preset.id}`}
														className="hover:bg-accent group flex items-center gap-1 rounded-md px-1.5 py-1"
													>
														<button
															type="button"
															role="menuitem"
															aria-label={`Apply ${preset.name}`}
															aria-current={isActive ? "true" : undefined}
															onClick={() => {
																setMenuOpen(false);
																run(() => presets.apply(preset.id));
															}}
															className="text-foreground flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left text-xs outline-none"
														>
															<CheckIcon
																aria-hidden="true"
																className={cn("size-3.5 shrink-0", !isActive && "invisible")}
															/>
															<span className="truncate">{preset.name}</span>
														</button>
														<div
															className={cn(
																"flex shrink-0 items-center gap-0.5 transition-opacity",
																isActive
																	? "opacity-100"
																	: "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
															)}
														>
															<button
																type="button"
																aria-label={`Rename ${preset.name}`}
																data-qa-id={`${qaId}-preset-rename-${preset.id}`}
																onClick={(event) => {
																	event.stopPropagation();
																	startRename(preset);
																}}
																className="text-muted-foreground hover:text-foreground hover:bg-state-hover focus-visible:ring-ring/50 flex size-6 items-center justify-center rounded outline-none focus-visible:ring-2"
															>
																<PencilIcon aria-hidden="true" className="size-3.5" />
															</button>
															<button
																type="button"
																aria-label={`Delete ${preset.name}`}
																data-qa-id={`${qaId}-preset-delete-${preset.id}`}
																onClick={(event) => {
																	event.stopPropagation();
																	setMenuOpen(false);
																	setDeletingWithNotify(preset);
																}}
																className="text-muted-foreground hover:text-destructive hover:bg-state-hover focus-visible:ring-ring/50 flex size-6 items-center justify-center rounded outline-none focus-visible:ring-2"
															>
																<Trash2Icon aria-hidden="true" className="size-3.5" />
															</button>
														</div>
													</div>
												);
											})
										)}
									</PopoverPrimitive.Popup>
								</PopoverPrimitive.Positioner>
							</PopoverPrimitive.Portal>
						</PopoverPrimitive.Root>

						{active && presets.unsaved ? (
							<div className="flex shrink-0 items-center gap-2">
								<button
									type="button"
									data-qa-id={`${qaId}-preset-create-new`}
									disabled={!canAddMore}
									onClick={startCreate}
									className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded px-1 py-0.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-40"
								>
									Create new
								</button>
								<button
									type="button"
									aria-label={`Update “${active.name}”`}
									data-qa-id={`${qaId}-preset-update`}
									onClick={() => run(() => presets.update(active.id))}
									className="border-border bg-muted/40 text-foreground hover:bg-state-hover focus-visible:ring-ring/50 rounded-md border px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2"
								>
									Update
								</button>
							</div>
						) : (
							<button
								type="button"
								data-qa-id={`${qaId}-preset-save`}
								disabled={Boolean((active && !presets.unsaved) || !canAddMore)}
								onClick={startCreate}
								className="text-foreground hover:text-primary focus-visible:ring-ring/50 shrink-0 rounded px-1 py-0.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-40"
							>
								Save
							</button>
						)}
					</div>
				)}
			</div>

			<AlertDialog
				open={deleting !== null}
				onOpenChange={(open) => {
					if (!open) setDeletingWithNotify(null);
				}}
			>
				<AlertDialogContent
					size="sm"
					container={container ?? undefined}
					data-qa-id={`${qaId}-preset-delete-dialog`}
				>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
						<AlertDialogDescription>
							This removes the saved reading preset. This cannot be undone.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel data-qa-id={`${qaId}-preset-delete-cancel`}>
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							data-qa-id={`${qaId}-preset-delete-confirm`}
							onClick={() => {
								if (!deleting) return;
								const id = deleting.id;
								setDeletingWithNotify(null);
								run(() => presets.remove(id));
							}}
						>
							Delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
