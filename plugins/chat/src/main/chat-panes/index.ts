import {
	KernelWindows,
	type AnyDomainObject,
	type DomainObjectHandle,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import {
	Chats,
	SIGNED_IN_KEY,
	Tool,
	type ChatSummary,
	type PermissionRequest,
} from "@kilo-desktop/plugin-core/contracts";
import {
	Panes,
	PERMISSION_AUTO_ANSWER_TIMEOUT_MS,
	shownPaneIds,
	WorkSessions,
	type Pane,
	type PaneStatus,
	type WorkSession,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	AGENT_PANE_KIND,
	AutoApprove,
	autoAnswerPolicy,
	ChatPanes,
	paneChatId,
	chatPaneObject,
	SUBAGENT_PANE_KIND,
	subagentPaneChildChatId,
	willAutoAnswerPermission,
} from "../../contracts";
import { createHeldPanePermissions } from "./held-pane-permissions";

type ChatsState = ReturnType<DomainObjectHandle<typeof Chats>["getState"]>;

/** The agent pane a chat-adopted work session is given (origin's and kilo.sessions' id). */
export const adoptedAgentPaneId = (workSessionId: string): string => `agent:${workSessionId}`;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Whether a chat or one of its descendants waits on the person. */
function waitsOnPerson(
	chats: ChatsState["chats"],
	chatId: string,
	hiddenPermissionIds?: ReadonlySet<string>,
): boolean {
	const asking = (chat: ChatSummary) =>
		chat.activity.pendingPermissionIds.some((id) => !hiddenPermissionIds?.has(id)) ||
		chat.activity.pendingQuestionIds.length > 0;
	const root = chats[chatId];
	if (root && asking(root)) return true;
	const descendants = new Set([chatId]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const chat of Object.values(chats)) {
			if (!chat.parentId || descendants.has(chat.id) || !descendants.has(chat.parentId)) continue;
			if (asking(chat)) return true;
			descendants.add(chat.id);
			grew = true;
		}
	}
	return false;
}

/** The tab badge for a chat: waiting on the person, working, or nothing. */
export function chatPaneStatus(
	chats: ChatsState | null,
	chatId: string | null,
	hiddenPermissionIds?: ReadonlySet<string>,
): PaneStatus | null {
	if (!chats?.ready || !chatId) return null;
	const chat = chats.chats[chatId];
	if (!chat) return null;
	if (waitsOnPerson(chats.chats, chatId, hiddenPermissionIds)) return "attention";
	return chat.activity.status === "idle" ? null : "busy";
}

/**
 * The tab's status with unread: a chat that stops working (`busy` → idle)
 * while its tab is off screen stays `unread` until the tab is shown. Unread is
 * kept while kilo.core's chats aren't read, so a restart doesn't lose it.
 */
export function withUnread(
	live: PaneStatus | null,
	previous: PaneStatus | null,
	onScreen: boolean,
	chatsRead: boolean,
): PaneStatus | null {
	if (live || onScreen) return live;
	if (previous === "unread") return "unread";
	return chatsRead && previous === "busy" ? "unread" : null;
}

/**
 * kilo.chat's panes in main, for every window:
 *
 * - **Agent panes for chat-adopted work sessions.** A work session that holds
 *   chats but has no panes record at all (kilo.work-sessions made it from a
 *   chat: one created on the Kilo CLI, by an external app, imported from
 *   origin) gets an agent pane showing its first chat, at activation and when
 *   such a work session is `created`. A person's new work session starts with
 *   no chat, and one whose panes were all closed keeps its empty record, so
 *   neither gets a pane it didn't ask for. This was kilo.sessions' job before
 *   the agent pane kind moved to kilo.chat.
 * - **Pane status.** Each agent pane's chat (`paneChatId`) and each
 *   subagent pane's child chat set the pane's `status` from kilo.core's
 *   chats: `attention` while it (or a subagent of it) waits on a permission
 *   or question, `busy` while it works, cleared otherwise — also when
 *   kilo.core is absent or the chat isn't listed, so a badge saved with the
 *   panes never outlives the turn it reported. A chat that finishes while
 *   its tab is off screen (not the tab its group shows, nor popped out) is
 *   `unread` until the tab is shown. Statuses are written only when they
 *   differ, and a write in flight is not repeated.
 */
export function activateChatPanes(sdk: PluginSdk): void {
	sdk.domainObjects.provide(ChatPanes, (ctx) => {
		const writing = new Map<string, PaneStatus | null>();

		const handles = () => ({
			panes: ctx.domainObjects.get(Panes),
			workSessions: ctx.domainObjects.get(WorkSessions),
			chats: ctx.domainObjects.get(Chats),
			autoApprove: ctx.domainObjects.get(AutoApprove),
		});

		const signInTools = () =>
			new Set<string>(
				sdk.extensions
					.list(Tool)
					.filter((tool) => tool.metadata.requiresSignIn)
					.map((tool) => tool.key),
			);

		const inFlightReads = new Map<string, Promise<readonly PermissionRequest[]>>();
		function readPermissionRequests(
			chats: DomainObjectHandle<typeof Chats>,
			chatId: string,
		): Promise<readonly PermissionRequest[]> {
			const existing = inFlightReads.get(chatId);
			if (existing) return existing;
			const promise = chats.methods.permissionRequests({ id: chatId }).finally(() => {
				if (inFlightReads.get(chatId) === promise) inFlightReads.delete(chatId);
			});
			inFlightReads.set(chatId, promise);
			return promise;
		}

		const heldPermissions = createHeldPanePermissions({
			autoAnswerPolicy: () =>
				autoAnswerPolicy({
					mode: handles().autoApprove?.getState().mode,
					signedIn: sdk.context.get(SIGNED_IN_KEY) === true,
					hasSignInTools: signInTools().size > 0,
				}),
			autoApproveHolding: () => handles().autoApprove?.getState().holding ?? [],
			willAutoAnswer: async (chatId, permissionId) => {
				const chats = handles().chats;
				if (!chats) return false;
				const requests = await readPermissionRequests(chats, chatId);
				const request = requests.find((item) => item.id === permissionId);
				if (!request) return true;
				return willAutoAnswerPermission(request.metadata, {
					mode: handles().autoApprove?.getState().mode,
					signedIn: sdk.context.get(SIGNED_IN_KEY) === true,
					matchesSignInTool: Boolean(request.toolKey && signInTools().has(request.toolKey)),
				});
			},
			revealAfterMs: PERMISSION_AUTO_ANSWER_TIMEOUT_MS,
			onChange: () => syncPanes(),
		});
		ctx.onDispose(() => {
			heldPermissions.dispose();
			inFlightReads.clear();
		});

		function openAdoptedPanes(candidates: readonly WorkSession[]): void {
			const { panes } = handles();
			if (!panes) return;
			const records = panes.getState().byWorkSession;
			for (const workSession of candidates) {
				const firstChatId = workSession.chatIds[0];
				if (!firstChatId || records[workSession.id]) continue;
				panes.methods
					.open({
						workSessionId: workSession.id,
						paneId: adoptedAgentPaneId(workSession.id),
						kind: AGENT_PANE_KIND,
						title: workSession.title,
						object: chatPaneObject(firstChatId),
					})
					.catch((error: unknown) =>
						ctx.logger.warn(
							`Could not open the agent pane of work session ${workSession.id}: ${errorText(error)}`,
						),
					);
			}
		}

		function paneChat(pane: Pane) {
			if (pane.kind === AGENT_PANE_KIND) return paneChatId(pane);
			if (pane.kind === SUBAGENT_PANE_KIND) return subagentPaneChildChatId(pane);
			return undefined;
		}

		/** Only chats attached to open agent/subagent panes (and their subagent descendants). */
		function trackedPaneChats(
			chats: ChatsState["chats"],
			byWorkSession: ReturnType<DomainObjectHandle<typeof Panes>["getState"]>["byWorkSession"],
		): Record<string, ChatSummary> {
			const rootIds = new Set<string>();
			for (const record of Object.values(byWorkSession)) {
				for (const pane of record.panes) {
					const chatId = paneChat(pane);
					if (chatId && chatId in chats) rootIds.add(chatId);
				}
			}
			if (rootIds.size === 0) return {};
			const tracked = new Set(rootIds);
			let grew = true;
			while (grew) {
				grew = false;
				for (const chat of Object.values(chats)) {
					if (chat.parentId && tracked.has(chat.parentId) && !tracked.has(chat.id)) {
						tracked.add(chat.id);
						grew = true;
					}
				}
			}
			const subset: Record<string, ChatSummary> = {};
			for (const id of tracked) {
				const chat = chats[id];
				if (chat) subset[id] = chat;
			}
			return subset;
		}

		function syncPanes(): void {
			const { panes, chats } = handles();
			if (!panes) return;
			const chatsState = chats?.getState() ?? null;
			const byWorkSession = panes.getState().byWorkSession;
			const hiddenPermissions = heldPermissions.sync(
				chatsState?.ready ? trackedPaneChats(chatsState.chats, byWorkSession) : {},
			);
			const windows = ctx.domainObjects.get(KernelWindows)?.getState() ?? null;
			const chatsRead = chatsState?.ready === true;
			for (const [workSessionId, record] of Object.entries(byWorkSession)) {
				const shown = shownPaneIds(workSessionId, record, windows);
				for (const pane of record.panes) {
					const chatId = paneChat(pane);
					if (chatId === undefined) continue;
					const listed = chatsRead && chatId !== null && chatId in chatsState.chats;
					const status = withUnread(
						chatPaneStatus(chatsState, chatId, hiddenPermissions),
						pane.status ?? null,
						shown.has(pane.id),
						listed,
					);
					const key = `${workSessionId}/${pane.id}`;
					if ((pane.status ?? null) === status) {
						writing.delete(key);
						continue;
					}
					if (writing.has(key) && writing.get(key) === status) continue;
					writing.set(key, status);
					panes.methods
						.update({ workSessionId, paneId: pane.id, status })
						.catch((error: unknown) =>
							ctx.logger.warn(`Could not update pane ${key}'s status: ${errorText(error)}`),
						)
						.finally(() => {
							if (writing.get(key) === status) writing.delete(key);
						});
				}
			}
		}

		const follow = <T extends AnyDomainObject>(
			domainObject: T,
			onAdded: (handle: DomainObjectHandle<T>) => (() => void)[],
		) => {
			let stops: (() => void)[] = [];
			ctx.domainObjects.track(domainObject, {
				added: (handle) => {
					stops = [handle.subscribe(syncPanes), ...onAdded(handle)];
					syncPanes();
				},
				removed: () => {
					for (const stop of stops) stop();
					stops = [];
					syncPanes();
				},
			});
		};

		const openAllAdopted = () =>
			openAdoptedPanes(handles().workSessions?.getState().workSessions ?? []);

		return {
			initialState: {},
			methods: {},
			start() {
				follow(Panes, () => {
					openAllAdopted();
					return [];
				});
				follow(WorkSessions, (workSessions) => {
					openAllAdopted();
					return [workSessions.on("created", ({ workSession }) => openAdoptedPanes([workSession]))];
				});
				follow(Chats, () => []);
				follow(AutoApprove, () => []);
				follow(KernelWindows, () => []);
				ctx.context.subscribe(syncPanes);
				ctx.extensions.subscribe(Tool, syncPanes);
			},
		};
	});
}
