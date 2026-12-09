import {
	definePlugin,
	environmentReady,
	mainHost,
	type DomainObjectHandle,
	type KernelLogger,
	type KernelPort,
	type MainHostServices,
	type PluginEntry,
	type PluginSdk,
} from "@kilo-desktop/kernel";
import { Panes, WorkSessions, Workspaces } from "@kilo-desktop/plugin-work-sessions/contracts";

import {
	DEFAULT_TERMINAL_READ_LINES,
	TERMINAL_HOST,
	TERMINAL_PANE_KIND,
	TERMINAL_PORT,
	Terminals,
	type TerminalConnectionArgs,
	type TerminalIdentity,
	type TerminalReadout,
} from "../contracts";
import { implementTerminalTools } from "./agent-tools";
import { createTerminalCwdResolver } from "./cwd";
import { importOriginHistory } from "./import-origin";
import { createTerminalPortHandler } from "./port";
import type { TerminalExit } from "./sessions/TerminalSessionManager";
import {
	KnownTerminalPanes,
	locateTerminalPane,
	terminalIdentityOf,
	terminalPanesOf,
} from "./terminal-panes";

/** What the entry needs from the session manager (a fake in tests). */
export interface TerminalManagerLike {
	attach(port: KernelPort, args: TerminalConnectionArgs): Promise<void>;
	close(identity: TerminalIdentity, deleteHistory: boolean): Promise<void>;
	read(identity: TerminalIdentity, lines: number): Promise<TerminalReadout | null>;
	isRunning(identity: TerminalIdentity): boolean;
	dispose(): Promise<void>;
}

export interface TerminalManagerDeps {
	readonly storageDir: string;
	/** Settles once the process environment is complete; shells start after it. */
	readonly environmentReady: () => Promise<void>;
	readonly resolveCwd: (cwd?: string) => Promise<string>;
	readonly onSessionExited: (identity: TerminalIdentity, exit: TerminalExit) => void;
	readonly onLabelChanged: (identity: TerminalIdentity, label: string) => void;
	readonly logger: KernelLogger;
}

export interface TerminalMainOptions {
	readonly createManager: (deps: TerminalManagerDeps) => TerminalManagerLike;
	/** Where terminals start when no folder is asked for. */
	readonly homeDirectory?: string;
	/** Origin's storage folder, whose transcripts are imported once. */
	readonly originStorageDir?: (sdk: PluginSdk) => string;
}

/** ghostty-web copies selections through navigator.clipboard; without this every copy falls back to execCommand. */
const CLIPBOARD_WRITE_PERMISSION = "clipboard-sanitized-write";

interface Persisted extends Record<string, unknown> {
	importedFromOrigin: boolean;
}

/**
 * kilo.terminal in main. The session manager owns every shell; this entry
 * ties shells to terminal panes. A pane's shell is its id under its work
 * session (or the one origin saved it under, in the pane's metadata). Panes
 * closing (and deleted work sessions, which drop their panes without `closed` events)
 * close their shells and delete their transcripts; a shell exiting closes its
 * pane; its label becomes the pane's title. Frames stream over the `session`
 * port, which waits for origin's transcripts to be imported (once, retried on
 * failure) so a reconnecting pane finds its history. Its agent tools open,
 * list and read the calling chat's work session's terminals.
 */
export function createTerminalMainEntry(options: TerminalMainOptions): PluginEntry {
	let teardown: (() => Promise<void>) | undefined;
	return definePlugin({
		register(sdk) {
			teardown = undefined;
			const host = mainHost(sdk);
			const ready = importOrigin(sdk, host, options.originStorageDir);
			const known = new KnownTerminalPanes();
			let panes: DomainObjectHandle<typeof Panes> | null = null;
			const panesState = () => panes?.getState() ?? { byWorkSession: {} };

			const listTerminals = (workSessionId: string) =>
				terminalPanesOf(panesState(), workSessionId).map((pane) => ({
					terminalId: pane.id,
					title: pane.title,
					running: manager.isRunning(terminalIdentityOf(workSessionId, pane)),
				}));
			const readTerminal = async (workSessionId: string, terminalId: string, lines: number) => {
				const pane = terminalPanesOf(panesState(), workSessionId).find(
					(candidate) => candidate.id === terminalId,
				);
				if (!pane) return null;
				await ready;
				return manager.read(terminalIdentityOf(workSessionId, pane), lines);
			};

			let manager!: TerminalManagerLike;
			const closeTerminal = (identity: TerminalIdentity) =>
				void manager.close(identity, true).catch((error: unknown) => {
					sdk.logger.warn("Could not close a terminal.", error);
				});

			sdk.domainObjects.provide(Terminals, (ctx) => {
				manager = options.createManager({
					storageDir: host.storage.dir,
					environmentReady: () => environmentReady(ctx),
					resolveCwd: createTerminalCwdResolver(
						() => ctx.domainObjects.get(Workspaces),
						options.homeDirectory,
					),
					logger: ctx.logger,
					onSessionExited: (identity, exit) => {
						const located = locateTerminalPane(panesState(), identity);
						ctx.emit("exited", {
							workSessionId: located?.workSessionId ?? identity.sessionId,
							terminalId: identity.terminalId,
							...exit,
						});
						if (located && panes) {
							void panes.methods
								.close({ workSessionId: located.workSessionId, paneId: located.pane.id })
								.catch(() => closeTerminal(identity));
						} else closeTerminal(identity);
					},
					onLabelChanged: (identity, label) => {
						const located = locateTerminalPane(panesState(), identity);
						if (!located || !panes || located.pane.title === label) return;
						void panes.methods
							.update({
								workSessionId: located.workSessionId,
								paneId: located.pane.id,
								title: label,
							})
							.catch(() => undefined);
					},
				});
				let disposed = false;
				const disposeAll = async () => {
					if (disposed) return;
					disposed = true;
					await manager.dispose();
				};
				teardown = disposeAll;
				ctx.onDispose(() => {
					if (!disposed) void disposeAll();
				});

				return {
					initialState: {},
					methods: {
						list: ({ workSessionId }) => listTerminals(workSessionId),
						read: ({ workSessionId, terminalId, lines }) =>
							readTerminal(workSessionId, terminalId, lines ?? DEFAULT_TERMINAL_READ_LINES),
						close: async ({ workSessionId, terminalId, deleteHistory }) => {
							const pane = terminalPanesOf(panesState(), workSessionId).find(
								(candidate) => candidate.id === terminalId,
							);
							await manager.close(
								pane
									? terminalIdentityOf(workSessionId, pane)
									: { sessionId: workSessionId, terminalId },
								deleteHistory ?? false,
							);
						},
					},
					start() {
						ctx.domainObjects.track(Panes, {
							added: (handle) => {
								panes = handle;
								known.remember(handle.getState());
								const stopState = handle.subscribe((state) => known.remember(state));
								const stopClosed = handle.on("closed", ({ workSessionId, pane }) => {
									if (pane.kind !== TERMINAL_PANE_KIND) return;
									known.forget(workSessionId, pane.id);
									closeTerminal(terminalIdentityOf(workSessionId, pane));
								});
								ctx.onDispose(() => {
									stopState();
									stopClosed();
								});
							},
							removed: () => {
								panes = null;
							},
						});
						ctx.domainObjects.track(WorkSessions, {
							added: (handle) => {
								ctx.onDispose(
									handle.on("deleted", ({ workSession }) => {
										const identities = new Map(
											[
												...known.takeWorkSession(workSession.id),
												...terminalPanesOf(panesState(), workSession.id).map((pane) =>
													terminalIdentityOf(workSession.id, pane),
												),
											].map((identity) => [
												`${identity.sessionId}\0${identity.terminalId}`,
												identity,
											]),
										);
										for (const identity of identities.values()) closeTerminal(identity);
									}),
								);
							},
							removed: () => {},
						});
					},
				};
			});

			implementTerminalTools(sdk, {
				panes: () => panes,
				list: listTerminals,
				read: readTerminal,
			});

			sdk.ports.handle(TERMINAL_PORT, createTerminalPortHandler(manager, ready, sdk.logger));

			if (host.embeddedHosts) {
				sdk.onDispose(
					host.embeddedHosts.register({
						host: TERMINAL_HOST,
						root: frameRoot(host),
						permissions: [CLIPBOARD_WRITE_PERMISSION],
					}),
				);
			}
		},
		async stop() {
			const dispose = teardown;
			teardown = undefined;
			await dispose?.();
		},
	});
}

/** The built frame; undefined where this build ships none. */
function frameRoot(host: MainHostServices): string | undefined {
	try {
		return host.assets?.resolve("resources/terminal");
	} catch {
		return undefined;
	}
}

async function importOrigin(
	sdk: PluginSdk,
	host: MainHostServices,
	originStorageDir: TerminalMainOptions["originStorageDir"],
): Promise<void> {
	const store = host.storage.kv<Persisted>({
		namespace: "terminal",
		defaults: { importedFromOrigin: false },
	});
	if (!originStorageDir || store.get("importedFromOrigin")) return;
	const origin = originStorageDir(sdk);
	try {
		await importOriginHistory(origin, host.storage.dir);
		store.set({ importedFromOrigin: true });
	} catch (error) {
		sdk.logger.warn(
			`Could not import terminal history from ${origin}; will try again next launch: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
}
