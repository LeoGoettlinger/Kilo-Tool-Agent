import pLimit from "p-limit";

import { KernelApp, type DomainObjectContext, type PluginSdk } from "@kilo-desktop/kernel";

import { FileWatcher, Workspaces, type WorkspacesState } from "../../contracts/model";
import { WorkspaceWatcher, type WatchSubscribeFn } from "./watcher/workspace-watcher";

export interface FileWatcherOptions {
	readonly subscribeFn: WatchSubscribeFn;
	readonly realpath: (path: string) => string | Promise<string>;
	readonly retryDelayMs?: number;
}

export interface FileWatcherLifecycle {
	start(): Promise<void>;
	stop(): Promise<void>;
}

const folderPaths = (state: WorkspacesState) =>
	state.workspaces.flatMap((workspace) => workspace.folders.map((folder) => folder.path));

/**
 * The workspace file watcher: one watch per workspace folder, reconciled
 * (serially, newest state wins) whenever the union of every workspace's
 * folders changes; batches go out as `kilo.work-sessions/file-watcher`
 * `changed` events. The domain object is provided at registration with nothing
 * watched, so subscribers can attach before watching starts; `start()` waits
 * for `kernel/app` to reach `"started"` (window shown) before creating native
 * watches, and `stop()` tears them down cleanly.
 */
export function activateFileWatcher(
	sdk: PluginSdk,
	options: FileWatcherOptions,
): FileWatcherLifecycle {
	let watcher: WorkspaceWatcher | undefined;
	let fileWatcherCtx: DomainObjectContext<typeof FileWatcher> | undefined;
	const fileWatcher = sdk.domainObjects.provide(FileWatcher, (ctx) => {
		fileWatcherCtx = ctx;
		return { initialState: { watched: [] }, methods: {} };
	});
	const publishStatus = () => {
		const directories = watcher?.status().directories ?? [];
		fileWatcher.setState({
			watched: directories.map(({ path, state }) => ({ path, state })),
		});
	};
	const limit = pLimit(1);
	const reconcile = (folders: readonly string[]) =>
		limit(async () => {
			watcher?.reconcileDirectories(new Set(folders));
			publishStatus();
		});

	let stopFollowing: (() => void) | undefined;
	let stopWaiting: (() => void) | undefined;
	let stopped = false;

	const waitForWindowShown = (): Promise<boolean> => {
		if (stopped) return Promise.resolve(false);
		const app = fileWatcherCtx!.domainObjects.get(KernelApp);
		if (!app) return Promise.resolve(true);
		const initial = app.getState().phase;
		if (initial === "started" || initial === "ready") return Promise.resolve(true);
		if (initial === "stopping" || initial === "stopped") return Promise.resolve(false);
		return new Promise<boolean>((resolve) => {
			let settled = false;
			const finish = (shown: boolean) => {
				if (settled) return;
				settled = true;
				stopWaiting = undefined;
				off();
				resolve(shown);
			};
			const off = app.on("phase-changed", ({ phase }) => {
				if (phase === "started" || phase === "ready") finish(true);
				else if (phase === "stopping" || phase === "stopped") finish(false);
			});
			stopWaiting = () => finish(false);
		});
	};

	const start = async () => {
		const shown = await waitForWindowShown();
		if (!shown || stopped) return;
		watcher = new WorkspaceWatcher({
			subscribeFn: options.subscribeFn,
			realpath: options.realpath,
			logger: sdk.logger,
			emit: (payload) => fileWatcher.emit("changed", payload),
			onStatusChange: publishStatus,
			...(options.retryDelayMs !== undefined ? { retryDelayMs: options.retryDelayMs } : {}),
		});
		const workspaces = fileWatcherCtx!.domainObjects.get(Workspaces);
		const initial = workspaces ? folderPaths(workspaces.getState()) : [];
		let lastFolders = JSON.stringify(initial);
		stopFollowing = workspaces?.subscribe((state) => {
			const folders = folderPaths(state);
			const key = JSON.stringify(folders);
			if (key === lastFolders) return;
			lastFolders = key;
			void reconcile(folders);
		});
		await reconcile(initial);
	};

	const stop = async () => {
		stopped = true;
		stopWaiting?.();
		stopFollowing?.();
		stopFollowing = undefined;
		const current = watcher;
		watcher = undefined;
		await current?.dispose();
		publishStatus();
	};

	return { start, stop };
}
