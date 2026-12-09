import { useEffect, useState } from "react";

import type { Contribution } from "@kilo-desktop/kernel";
import { useDomainObject, useDomainObjectState, useExtensions } from "@kilo-desktop/kernel/web";
import { FieldError } from "@kilo-desktop/ui/components/field";
import { Input } from "@kilo-desktop/ui/components/input";
import { SettingsTarget } from "@kilo-desktop/ui/components/settings-page-header";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@kilo-desktop/ui/components/select";
import { SummaryCard } from "@kilo-desktop/ui/components/summary-card";
import { Switch } from "@kilo-desktop/ui/components/switch";

import {
	INACTIVE_SESSION_CLEANUP_RULE,
	MAX_INACTIVE_DAYS,
	MIN_INACTIVE_DAYS,
	SessionCleanup,
	SessionCleanupRule,
	sessionCleanupRuleAction,
	type SessionCleanupAction,
	type SessionCleanupState,
	type SessionCleanupUpdatePatch,
} from "../../contracts/model";
import type { CleanupSectionProps } from "../../contracts/ui";

type Rule = Contribution<typeof SessionCleanupRule>;

interface SessionsDraft {
	readonly actions: Record<string, SessionCleanupAction>;
	readonly rules: Record<string, boolean>;
	readonly daysText: string;
}

const selectState = (state: SessionCleanupState): SessionCleanupState => state;

const hasDays = (rule: Rule): boolean => rule.key === INACTIVE_SESSION_CLEANUP_RULE;
const qaId = (key: string): string => `session-cleanup-rule-${key.replace("/", "-")}`;

const ACTION_OPTIONS: readonly { readonly value: SessionCleanupAction; readonly label: string }[] =
	[
		{ value: "off", label: "Off" },
		{ value: "archive", label: "Archive" },
		{ value: "delete", label: "Delete" },
	];

/** Grouped card matching the other settings pages, with a nested reveal panel under active rules. */
const CARD = "bg-card min-w-0 overflow-hidden rounded-lg border";
const OPTIONS = "border-border bg-background/60 border-t py-1";

function parseInactiveDays(value: string): number | null {
	const trimmed = value.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const parsed = Number(trimmed);
	if (!Number.isInteger(parsed) || parsed < MIN_INACTIVE_DAYS || parsed > MAX_INACTIVE_DAYS) {
		return null;
	}
	return parsed;
}

function seedDraft(
	rules: readonly Rule[],
	topLevel: readonly Rule[],
	children: readonly Rule[],
	state: SessionCleanupState,
): SessionsDraft {
	const actions: Record<string, SessionCleanupAction> = {};
	for (const rule of topLevel) {
		actions[rule.key] = sessionCleanupRuleAction(rules, rule.key, state);
	}
	const childRules: Record<string, boolean> = {};
	for (const child of children) {
		childRules[child.key] = state.rules[child.key] ?? child.metadata.defaultEnabled;
	}
	return { actions, rules: childRules, daysText: String(state.inactiveDays) };
}

function evaluateDraft(
	draft: SessionsDraft,
	rules: readonly Rule[],
	topLevel: readonly Rule[],
	childRules: readonly Rule[],
	state: SessionCleanupState,
) {
	const inactiveEnabled = (draft.actions[INACTIVE_SESSION_CLEANUP_RULE] ?? "off") !== "off";
	const parsedDays = parseInactiveDays(draft.daysText);
	const valid = !inactiveEnabled || parsedDays !== null;

	const actions: Record<string, SessionCleanupAction> = {};
	for (const rule of topLevel) {
		const next = draft.actions[rule.key] ?? sessionCleanupRuleAction(rules, rule.key, state);
		if (next !== sessionCleanupRuleAction(rules, rule.key, state)) {
			actions[rule.key] = next;
		}
	}
	const nextRules: Record<string, boolean> = {};
	for (const child of childRules) {
		const saved = state.rules[child.key] ?? child.metadata.defaultEnabled;
		const next = draft.rules[child.key] ?? saved;
		if (next !== saved) nextRules[child.key] = next;
	}

	const daysChanged =
		inactiveEnabled &&
		(parsedDays !== state.inactiveDays || draft.daysText.trim() !== String(state.inactiveDays));
	const dirty = Object.keys(actions).length > 0 || Object.keys(nextRules).length > 0 || daysChanged;

	const patch: {
		actions?: Record<string, SessionCleanupAction>;
		rules?: Record<string, boolean>;
		inactiveDays?: number;
	} = {};
	if (Object.keys(actions).length > 0) patch.actions = actions;
	if (Object.keys(nextRules).length > 0) patch.rules = nextRules;
	if (inactiveEnabled && parsedDays !== null && parsedDays !== state.inactiveDays) {
		patch.inactiveDays = parsedDays;
	}
	const hasDeleteRule = topLevel.some(
		(rule) =>
			(draft.actions[rule.key] ?? sessionCleanupRuleAction(rules, rule.key, state)) === "delete",
	);

	return { dirty, valid, patch: patch as SessionCleanupUpdatePatch, hasDeleteRule };
}

/**
 * Settings → Cleanup → Sessions: edits are staged locally and saved together via
 * the Cleanup page's shared Save / Discard bar.
 */
export function SessionCleanupSettings({ form }: CleanupSectionProps) {
	const rules = useExtensions(SessionCleanupRule);
	const sessionCleanup = useDomainObject(SessionCleanup);
	const state = useDomainObjectState(SessionCleanup, selectState);
	const [draft, setDraft] = useState<SessionsDraft | null>(null);

	useEffect(() => () => form?.setDraft(null), [form]);

	const toggles = rules.filter((rule) => rule.metadata.configurable);
	const topLevel = toggles.filter(
		(rule) => !rule.metadata.parent || !toggles.some(({ key }) => key === rule.metadata.parent),
	);
	const childRules = toggles.filter(
		(rule) => rule.metadata.parent && toggles.some(({ key }) => key === rule.metadata.parent),
	);

	const actionFor = (key: string): SessionCleanupAction => {
		if (!state) return "off";
		return draft?.actions[key] ?? sessionCleanupRuleAction(rules, key, state);
	};

	const childEnabledFor = (child: Rule): boolean => {
		if (!state) return false;
		return draft?.rules[child.key] ?? state.rules[child.key] ?? child.metadata.defaultEnabled;
	};

	const daysText = draft?.daysText ?? (state ? String(state.inactiveDays) : "");
	const inactiveEnabled = actionFor(INACTIVE_SESSION_CLEANUP_RULE) !== "off";
	const daysValid = !inactiveEnabled || parseInactiveDays(daysText) !== null;

	const clearDraft = () => {
		setDraft(null);
		form?.setDraft(null);
	};

	const edit = (mutate: (base: SessionsDraft) => SessionsDraft) => {
		if (!state) return;
		const next = mutate(draft ?? seedDraft(rules, topLevel, childRules, state));
		const evaluated = evaluateDraft(next, rules, topLevel, childRules, state);
		if (!evaluated.dirty) {
			clearDraft();
			return;
		}
		setDraft(next);
		form?.setDraft({
			dirty: true,
			valid: evaluated.valid,
			previewDelete: async () => {
				if (!evaluated.valid || !evaluated.hasDeleteRule || !sessionCleanup) return null;
				const preview = await sessionCleanup.methods.preview(evaluated.patch);
				return preview.deleteCount > 0
					? { singular: "session", plural: "sessions", count: preview.deleteCount }
					: null;
			},
			save: async () => {
				if (!evaluated.valid || !sessionCleanup) return;
				await sessionCleanup.methods.update(evaluated.patch);
				clearDraft();
			},
			discard: clearDraft,
		});
	};

	return (
		<div className="flex min-w-0 flex-col gap-3" data-qa-id="session-cleanup-settings">
			<div className={CARD}>
				<div className="divide-border divide-y">
					{topLevel.map((rule) => {
						const action = actionFor(rule.key);
						const enabled = action !== "off";
						const children = childRules.filter((child) => child.metadata.parent === rule.key);
						const showOptions =
							enabled && state !== undefined && (hasDays(rule) || children.length > 0);
						return (
							<div key={rule.key}>
								<RuleActionSelect
									rule={rule}
									action={action}
									disabled={!state}
									onChange={(next) =>
										edit((base) => ({
											...base,
											actions: { ...base.actions, [rule.key]: next },
										}))
									}
								/>
								{showOptions ? (
									<div className={OPTIONS} data-qa-id={`${qaId(rule.key)}-options`}>
										{hasDays(rule) ? (
											<InactiveDays
												action={action === "delete" ? "delete" : "archive"}
												value={daysText}
												valid={daysValid}
												onChange={(nextText) => edit((base) => ({ ...base, daysText: nextText }))}
											/>
										) : null}
										{children.map((child) => (
											<RuleToggle
												key={child.key}
												rule={child}
												checked={childEnabledFor(child)}
												disabled={false}
												onChange={(checked) =>
													edit((base) => ({
														...base,
														rules: { ...base.rules, [child.key]: checked },
													}))
												}
											/>
										))}
									</div>
								) : null}
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
}

function RuleActionSelect({
	rule,
	action,
	disabled,
	onChange,
}: {
	readonly rule: Rule;
	readonly action: SessionCleanupAction;
	readonly disabled: boolean;
	readonly onChange: (action: SessionCleanupAction) => void;
}) {
	const id = qaId(rule.key);
	return (
		<SettingsTarget setting={rule.key}>
			<SummaryCard.Row>
				<SummaryCard.Content>
					<SummaryCard.Title>
						<label htmlFor={id}>{rule.metadata.title}</label>
					</SummaryCard.Title>
					{rule.metadata.description ? (
						<SummaryCard.Description>{rule.metadata.description}</SummaryCard.Description>
					) : null}
				</SummaryCard.Content>
				<SummaryCard.Actions>
					<Select
						value={action}
						items={ACTION_OPTIONS}
						disabled={disabled}
						onValueChange={(value) => {
							if (value === "off" || value === "archive" || value === "delete") {
								onChange(value);
							}
						}}
					>
						<SelectTrigger
							id={id}
							aria-label={rule.metadata.title}
							className="h-8! w-28"
							data-qa-id={id}
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{ACTION_OPTIONS.map((option) => (
									<SelectItem
										key={option.value}
										value={option.value}
										data-qa-id={`${id}-${option.value}`}
									>
										{option.label}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</SummaryCard.Actions>
			</SummaryCard.Row>
		</SettingsTarget>
	);
}

function RuleToggle({
	rule,
	checked,
	disabled,
	onChange,
}: {
	readonly rule: Rule;
	readonly checked: boolean;
	readonly disabled: boolean;
	readonly onChange: (checked: boolean) => void;
}) {
	const id = qaId(rule.key);
	return (
		<div>
			<SummaryCard.Row>
				<SummaryCard.Content>
					<SummaryCard.Title>
						<label htmlFor={id}>{rule.metadata.title}</label>
					</SummaryCard.Title>
					{rule.metadata.description ? (
						<SummaryCard.Description>{rule.metadata.description}</SummaryCard.Description>
					) : null}
				</SummaryCard.Content>
				<SummaryCard.Actions>
					<Switch
						id={id}
						checked={checked}
						disabled={disabled}
						onCheckedChange={onChange}
						aria-label={rule.metadata.title}
						data-qa-id={id}
					/>
				</SummaryCard.Actions>
			</SummaryCard.Row>
		</div>
	);
}

function InactiveDays({
	action,
	value,
	valid,
	onChange,
}: {
	readonly action: "archive" | "delete";
	readonly value: string;
	readonly valid: boolean;
	readonly onChange: (value: string) => void;
}) {
	const label = action === "delete" ? "Delete after" : "Archive after";

	return (
		<div>
			<SummaryCard.Row>
				<SummaryCard.Content>
					<SummaryCard.Title>
						<label htmlFor="session-cleanup-inactive-days">{label}</label>
					</SummaryCard.Title>
					<SummaryCard.Description>Days without activity.</SummaryCard.Description>
				</SummaryCard.Content>
				<SummaryCard.Actions>
					<div className="flex items-center gap-2">
						<Input
							id="session-cleanup-inactive-days"
							type="number"
							inputMode="numeric"
							min={MIN_INACTIVE_DAYS}
							max={MAX_INACTIVE_DAYS}
							value={value}
							aria-invalid={!valid}
							onChange={(event) => onChange(event.target.value)}
							className="h-7 w-20 text-sm"
							data-qa-id="session-cleanup-inactive-days"
						/>
						<span className="text-muted-foreground text-sm">days</span>
					</div>
				</SummaryCard.Actions>
			</SummaryCard.Row>
			{valid ? null : (
				<FieldError className="px-3 pb-3 text-sm">
					Enter a whole number of days from {MIN_INACTIVE_DAYS} to {MAX_INACTIVE_DAYS}.
				</FieldError>
			)}
		</div>
	);
}
