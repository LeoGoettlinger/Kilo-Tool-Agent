import {
	KernelCommand,
	type DomainObjectAccess,
	type DomainObjectContext,
	type DomainObjectProvider,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import {
	Panes,
	WorkSessions,
	WorkSessionsWindow,
	Workspaces,
	type Pane,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	AGENT_PANE_KIND,
	chatPaneObject,
	Composer,
	Drafts,
	type ComposerState,
} from "../contracts";
import { mentionDirective } from "./composer/mention-codec";

const COMPOSER_INPUT = '[data-slot="aui_composer-shell"] [contenteditable="true"]';
const COMPOSER_SHELL = '[data-slot="aui_composer-shell"]';
/** On each agent pane's root: the work session it belongs to. */
export const SESSION_ATTRIBUTE = "data-kilo-agent-session";
const FOCUSED_KEY = "composerFocused";

export interface MountedComposer {
	/** The work session the pane belongs to, or null for the New Session page. */
	readonly workSessionId: string | null;
	readonly paneId: string;
	readonly focus: () => void;
	readonly getText: () => string;
	readonly setText: (text: string) => void;
}

/** Focuses the composer inside `root`, if it shows one. */
export function focusComposerIn(root: HTMLElement | null): boolean {
	const input = root?.querySelector<HTMLElement>(COMPOSER_INPUT);
	if (!input) return false;
	input.focus({ preventScroll: true });
	return true;
}

/** `text` after `current`, separated by a space or line break when it needs one. */
export function appendText(current: string, text: string): string {
	if (!current) return text;
	return /\s$/u.test(current) ? `${current}${text}` : `${current} ${text}`;
}

/**
 * This window's composers: the `kilo.chat/composer` domain object and the
 * `focus-composer` command over the agent panes mounted here.
 *
 * - Panes register while mounted. A focus or insert asked of a work session whose
 *   agent pane isn't mounted opens (or adds) it and waits for it to mount.
 * - Unsent text is kept per agent pane, and for the New Session page, in main's
 *   `kilo.chat/drafts` (composers report it as it changes), so a composer
 *   mounted again, in this window or another (a session switch, a pop-out, a
 *   reload), starts with it. A work session's own text (a new chat prefilled
 *   before its pane exists) goes to the first of its agent panes to mount. A
 *   draft is dropped once its text is sent. What this window wrote is read
 *   back at once (`#written`), before main's copy arrives.
 * - `startChat` starts a chat as the New Session page does (a work session
 *   in a workspace with its chat, opened in an agent pane) with the text
 *   left unsent.
 */
export class ComposerFocus {
	readonly #mounted = new Set<MountedComposer>();
	/** Drafts this window wrote that main may not have mirrored back yet, by `draftKey`. */
	readonly #written = new Map<string, WrittenDraft>();
	/** Text given back to a mounted composer that it doesn't show yet, by `draftKey`. */
	readonly #restoring = new Map<string, string>();
	#pending: { workSessionId: string; paneId: string } | undefined;
	#provider: DomainObjectProvider<typeof Composer> | undefined;
	#ctx: DomainObjectContext<typeof Composer> | undefined;

	/** Provides the window's `composer` domain object. */
	provide(sdk: PluginSdk): void {
		this.#provider = sdk.domainObjects.provide(Composer, (ctx) => {
			this.#ctx = ctx;
			return {
				initialState: { focusedWorkSessionId: null },
				methods: {
					focus: ({ workSessionId }) => this.focusSession(ctx, workSessionId),
					insert: ({ workSessionId, text }) => this.#insert(ctx, workSessionId, text),
					insertMention: ({ workSessionId, source, id, label }) =>
						this.#insert(ctx, workSessionId, mentionDirective({ source, id, label })),
					startChat: async ({ text, workspaceId }) => {
						const workSessions = ctx.domainObjects.get(WorkSessions);
						if (!workSessions) throw new Error("Work sessions aren't available.");
						const workspace =
							workspaceId === undefined
								? (ctx.domainObjects.get(Workspaces)?.getState().activeId ?? null)
								: workspaceId;
						const workSession = await workSessions.methods.create({ workspaceId: workspace });
						const chat = await workSessions.methods.createChat({ id: workSession.id });
						await ctx.domainObjects.get(Panes)?.methods.open({
							workSessionId: workSession.id,
							kind: AGENT_PANE_KIND,
							object: chatPaneObject(chat.id),
						});
						this.setDraft(workSession.id, text);
						await ctx.domainObjects
							.get(WorkSessionsWindow)
							?.methods.openWorkSession({ workSessionId: workSession.id });
						await this.focusSession(ctx, workSession.id);
						return { workSessionId: workSession.id };
					},
				},
				start: () => {
					let stopSettling = () => {};
					ctx.domainObjects.track(Drafts, {
						added: (drafts) => {
							stopSettling = drafts.subscribe(() => this.#settleWritten());
						},
						removed: () => stopSettling(),
					});
				},
			};
		});
	}

	async #insert(
		sdk: { readonly domainObjects: DomainObjectAccess },
		workSessionId: string | undefined,
		text: string,
	): Promise<void> {
		const target = workSessionId ?? activeWorkSession(sdk);
		if (!target) return;
		const pane = await this.#showAgentPane(sdk, target);
		const mounted = pane ? this.#find(target, pane.id) : undefined;
		if (mounted) mounted.setText(appendText(mounted.getText(), text));
		else this.setDraft(target, appendText(this.draft(target, pane?.id), text), pane?.id);
		if (pane) this.#focusPane(target, pane.id);
	}

	get state(): ComposerState {
		return this.#provider?.state ?? { focusedWorkSessionId: null };
	}

	/** The pane's unsent text, the work session's own (without a pane), or the New Session page's (null). */
	draft(workSessionId: string | null, paneId?: string): string {
		const targetPane = workSessionId === null ? undefined : paneId;
		return (
			this.#written.get(draftKey(workSessionId, targetPane))?.text ??
			this.#mainDraft(workSessionId, targetPane)
		);
	}

	setDraft(workSessionId: string | null, text: string, paneId?: string): void {
		const drafts = this.#drafts();
		const targetPane = workSessionId === null ? undefined : paneId;
		if (!drafts || this.draft(workSessionId, targetPane) === text) return;
		const key = draftKey(workSessionId, targetPane);
		const written: WrittenDraft = { workSessionId, paneId: targetPane, text, settled: false };
		this.#written.set(key, written);
		const payload =
			workSessionId === null
				? { text }
				: { workSessionId, ...(targetPane ? { paneId: targetPane } : {}), text };
		void drafts.methods
			.setText(payload)
			.catch((error: unknown) => console.warn("[kilo.chat] Could not keep the draft", error))
			.finally(() => {
				written.settled = true;
				const current = this.#written.get(key) === written;
				if (current && this.#mainDraft(workSessionId, targetPane) === text) {
					this.#written.delete(key);
				}
			});
	}

	#drafts() {
		return this.#ctx?.domainObjects.get(Drafts) ?? null;
	}

	#mainDraft(workSessionId: string | null, paneId?: string): string {
		const state = this.#drafts()?.getState();
		if (workSessionId === null) return state?.newSession ?? "";
		const drafts = state?.drafts[workSessionId];
		return (paneId ? drafts?.panes?.[paneId] : drafts?.text) ?? "";
	}

	/**
	 * On main's update, forgets the writes it now has, and those it answered
	 * before (its copy holds them, or a later write from another window).
	 */
	#settleWritten(): void {
		for (const [key, written] of this.#written) {
			if (
				written.text === this.#mainDraft(written.workSessionId, written.paneId) ||
				written.settled
			) {
				this.#written.delete(key);
			}
		}
	}

	/**
	 * A mounted composer's unsent text, as it changes. Until a composer shows the
	 * text it was given back, it reports its empty text from before: that is
	 * not the person clearing it.
	 */
	reportDraft(workSessionId: string | null, paneId: string, text: string): void {
		const targetPane = workSessionId === null ? undefined : paneId;
		const key = draftKey(workSessionId, targetPane);
		const restoring = this.#restoring.get(key);
		if (restoring !== undefined) {
			if (!text) return;
			this.#restoring.delete(key);
			if (text === restoring) return;
		}
		this.setDraft(workSessionId, text, targetPane);
	}

	/** Clears the composer's draft unconditionally (e.g. once sent). */
	clearDraft(workSessionId: string | null, paneId: string): void {
		const targetPane = workSessionId === null ? undefined : paneId;
		this.#restoring.delete(draftKey(workSessionId, targetPane));
		this.setDraft(workSessionId, "", targetPane);
	}

	setFocused(workSessionId: string | null): void {
		const provider = this.#provider;
		if (!provider || provider.state.focusedWorkSessionId === workSessionId) return;
		provider.setState({ ...provider.state, focusedWorkSessionId: workSessionId });
	}

	register(composer: MountedComposer): () => void {
		const { workSessionId, paneId } = composer;
		const targetPane = workSessionId === null ? undefined : paneId;
		if (workSessionId !== null) this.#mounted.add(composer);
		if (!composer.getText()) {
			const own = this.draft(workSessionId, targetPane);
			const unclaimed = workSessionId !== null && !own ? this.draft(workSessionId) : "";
			const restored = own || unclaimed;
			if (restored) {
				this.#restoring.set(draftKey(workSessionId, targetPane), restored);
				composer.setText(restored);
			}
			if (workSessionId !== null && unclaimed) {
				this.setDraft(workSessionId, unclaimed, paneId);
				this.setDraft(workSessionId, "");
			}
		}
		const pending = this.#pending;
		if (
			workSessionId !== null &&
			pending?.workSessionId === workSessionId &&
			pending.paneId === paneId
		) {
			this.#pending = undefined;
			requestAnimationFrame(composer.focus);
		}
		return () => {
			this.#mounted.delete(composer);
			this.#restoring.delete(draftKey(workSessionId, targetPane));
		};
	}

	/** The command: the open work session's agent pane, made active (or added), then its composer. */
	focusActive(sdk: { readonly domainObjects: DomainObjectAccess }): Promise<void> {
		return this.focusSession(sdk, undefined);
	}

	async focusSession(
		sdk: { readonly domainObjects: DomainObjectAccess },
		workSessionId: string | undefined,
	): Promise<void> {
		const target = workSessionId ?? activeWorkSession(sdk);
		if (!target) return;
		const pane = await this.#showAgentPane(sdk, target);
		if (pane) this.#focusPane(target, pane.id);
	}

	/** The work session's active agent pane, else its first brought forward, else a new one. */
	async #showAgentPane(
		sdk: { readonly domainObjects: DomainObjectAccess },
		workSessionId: string,
	): Promise<Pane | null> {
		const panes = sdk.domainObjects.get(Panes);
		if (!panes) return null;
		const state = panes.getState().byWorkSession[workSessionId];
		const active = state?.panes.find((pane) => pane.id === state.activePaneId);
		if (active?.kind === AGENT_PANE_KIND) return active;
		const firstAgent = state?.panes.find((pane) => pane.kind === AGENT_PANE_KIND);
		if (!firstAgent) return panes.methods.open({ workSessionId, kind: AGENT_PANE_KIND });
		await panes.methods.activate({ workSessionId, paneId: firstAgent.id });
		return firstAgent;
	}

	/** Focuses the pane's composer now, or once it mounts. */
	#focusPane(workSessionId: string, paneId: string): void {
		const mounted = this.#find(workSessionId, paneId);
		if (mounted) requestAnimationFrame(mounted.focus);
		else this.#pending = { workSessionId, paneId };
	}

	#find(workSessionId: string, paneId: string): MountedComposer | undefined {
		return [...this.#mounted].find(
			(composer) => composer.workSessionId === workSessionId && composer.paneId === paneId,
		);
	}
}

interface WrittenDraft {
	readonly workSessionId: string | null;
	readonly paneId: string | undefined;
	readonly text: string;
	settled: boolean;
}

/** `#written`'s key: the pane's draft, the work session's own, or `""` for the New Session page. */
function draftKey(workSessionId: string | null, paneId: string | undefined): string {
	if (workSessionId === null) return "";
	return paneId ? `${workSessionId}\n${paneId}` : workSessionId;
}

function activeWorkSession(sdk: { readonly domainObjects: DomainObjectAccess }): string | null {
	return sdk.domainObjects.get(WorkSessionsWindow)?.getState().activeWorkSessionId ?? null;
}

/**
 * Keeps `composerFocused` true while a composer in this window has keyboard
 * focus, and the composer domain's `focusedWorkSessionId` on its work session.
 */
export function followComposerFocus(sdk: PluginSdk, focus: ComposerFocus): () => void {
	const update = () => {
		const shell = document.activeElement?.closest(COMPOSER_SHELL);
		const workSessionId =
			shell?.closest(`[${SESSION_ATTRIBUTE}]`)?.getAttribute(SESSION_ATTRIBUTE) ?? null;
		try {
			sdk.context.set(FOCUSED_KEY, shell != null);
			focus.setFocused(shell ? workSessionId : null);
		} catch {
			// The plugin is deactivating; its keys go with it.
		}
	};
	document.addEventListener("focusin", update);
	document.addEventListener("focusout", update);
	update();
	return () => {
		document.removeEventListener("focusin", update);
		document.removeEventListener("focusout", update);
	};
}

/**
 * The window's composers: the `kilo.chat/composer` domain object, the
 * `composerFocused` key and the `focus-composer` command.
 */
export function activateComposerFocus(sdk: PluginSdk, focus: ComposerFocus): void {
	focus.provide(sdk);
	sdk.onDispose(followComposerFocus(sdk, focus));
	sdk.extensions.implement(KernelCommand, "focus-composer", () => focus.focusActive(sdk));
}
