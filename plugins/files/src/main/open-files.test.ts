import { afterEach, describe, expect, it } from "vitest";

import { definePlugin, type DomainObjectProvider } from "@kilo-desktop/kernel";
import { createTestKernelPair, type TestKernelPair } from "@kilo-desktop/kernel/testing";
import workSessionsManifest from "@kilo-desktop/plugin-work-sessions/plugin.json";
import {
	EMPTY_WORK_SESSION_PANES,
	Panes,
	WORK_SESSIONS_DEFINITIONS,
	type Pane,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import manifest from "../../plugin.json";
import { FILES_DEFINITIONS, FILES_PLUGIN_ID, OpenFiles, type OpenFilesMoved } from "../contracts";
import { FILES_PANE_KIND } from "../contracts/panes";
import { createFilesMainEntry } from "./entry";

const pairs: TestKernelPair[] = [];

afterEach(async () => {
	await Promise.all(pairs.splice(0).map(({ main }) => main.stop()));
});

const pane = (id: string): Pane => ({
	id,
	kind: FILES_PANE_KIND,
	title: id,
	metadata: {},
	ordinal: 1,
});

async function boot() {
	let panes!: DomainObjectProvider<typeof Panes>;
	const unused = () => {
		throw new Error("unused");
	};
	const pair = await createTestKernelPair({
		main: [
			{
				manifest: workSessionsManifest,
				definitions: WORK_SESSIONS_DEFINITIONS,
				entry: definePlugin({
					register(sdk) {
						panes = sdk.domainObjects.provide(Panes, () => ({
							initialState: {
								byWorkSession: {
									s1: { ...EMPTY_WORK_SESSION_PANES, panes: [pane("a"), pane("b")] },
								},
							},
							methods: {
								open: unused,
								openObject: unused,
								activate: unused,
								update: unused,
								close: unused,
								setLayout: unused,
								setArrangement: unused,
							},
						}));
					},
				}),
			},
			{ manifest, definitions: FILES_DEFINITIONS, entry: createFilesMainEntry() },
		],
		renderer: [
			{ manifest: workSessionsManifest, definitions: WORK_SESSIONS_DEFINITIONS },
			{ manifest, definitions: FILES_DEFINITIONS, entry: definePlugin({ register() {} }) },
		],
	});
	pairs.push(pair);
	const popOut = await pair.openWindow("pop", { role: "secondary", params: {} });
	const filesIn = (kernel: TestKernelPair["renderer"]) =>
		kernel.sdkFor(FILES_PLUGIN_ID).domainObjects.get(OpenFiles)!;
	const openFiles = pair.main.kernelSdk.domainObjects.get(OpenFiles)!;
	return {
		...pair,
		panes,
		openFiles,
		mainWindow: filesIn(pair.renderer),
		popOut: filesIn(popOut),
		documents: () => openFiles.getState().documents,
	};
}

const report = (paneId: string, dirty = false) => ({
	workSessionId: "s1",
	paneId,
	path: `/w/${paneId}.ts`,
	dirty,
	saving: false,
});

describe("open files (main)", () => {
	it("records each window's documents under the window that reported them", async () => {
		const { mainWindow, popOut, documents } = await boot();

		await mainWindow.methods.report(report("a"));
		await popOut.methods.report(report("b", true));

		expect(documents()).toEqual([
			{ ...report("a"), windowId: "main" },
			{ ...report("b", true), windowId: "pop" },
		]);
	});

	it("keeps one entry per pane, from the window it moved to", async () => {
		const { mainWindow, popOut, documents } = await boot();
		await mainWindow.methods.report(report("a", true));

		await popOut.methods.report(report("a", true));
		await mainWindow.methods.forget({ workSessionId: "s1", paneId: "a" });

		expect(documents()).toEqual([{ ...report("a", true), windowId: "pop" }]);
	});

	it("drops a window's entries when it resets or closes", async () => {
		const { main, mainWindow, popOut, documents } = await boot();
		await mainWindow.methods.report(report("a"));
		await popOut.methods.report(report("b"));

		await mainWindow.methods.reset(undefined);
		expect(documents().map((entry) => entry.paneId)).toEqual(["b"]);

		main.windowEvents.opened("pop", { role: "secondary" });
		main.windowEvents.closed("pop");
		expect(documents()).toEqual([]);
	});

	it("drops an entry when its pane closes", async () => {
		const { mainWindow, panes, documents } = await boot();
		await mainWindow.methods.report(report("a"));
		await mainWindow.methods.report(report("b"));

		panes.setState({
			byWorkSession: { s1: { ...EMPTY_WORK_SESSION_PANES, panes: [pane("b")] } },
		});

		expect(documents().map((entry) => entry.paneId)).toEqual(["b"]);
	});

	it("announces a move to every window", async () => {
		const { mainWindow, popOut } = await boot();
		const heard: OpenFilesMoved[] = [];
		popOut.on("moved", (moved) => heard.push(moved));
		const moved = { workSessionId: "s1", from: "/w/a.ts", to: "/w/b.ts" };

		await mainWindow.methods.announceMove(moved);

		expect(heard).toEqual([moved]);
	});

	it("takes reports only from kilo.files' windows", async () => {
		const { renderer, openFiles } = await boot();

		await expect(openFiles.methods.report(report("a"))).rejects.toMatchObject({
			code: "PERMISSION_DENIED",
		});
		await expect(
			renderer.kernelSdk.domainObjects.get(OpenFiles)!.methods.report(report("a")),
		).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
	});
});
