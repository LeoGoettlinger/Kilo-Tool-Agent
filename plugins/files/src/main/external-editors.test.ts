import { afterEach, describe, expect, it, vi } from "vitest";

import { ExternalEditorService } from "./external-editors";

describe("ExternalEditorService", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("lists only editors with an available host command in product order", async () => {
		const resolveCommand = vi.fn(async (commands: readonly string[]) => {
			const command = commands.find((candidate) =>
				["cursor", "code", "zeditor"].includes(candidate),
			);
			return command ? `/usr/local/bin/${command}` : null;
		});
		const service = new ExternalEditorService({
			resolveCommand,
			launchDetached: vi.fn(),
		});

		await expect(service.listAvailable()).resolves.toEqual(["cursor", "vscode", "zed"]);
	});

	it("discovers editor commands from the process PATH", async () => {
		vi.stubEnv("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin");
		const resolveCommand = vi.fn(
			async (commands: readonly string[], searchPath: string | undefined) =>
				commands.includes("cursor") && searchPath?.includes("/usr/local/bin")
					? "/usr/local/bin/cursor"
					: null,
		);
		const service = new ExternalEditorService({
			resolveCommand,
			launchDetached: vi.fn(),
		});

		await expect(service.listAvailable()).resolves.toEqual(["cursor"]);

		expect(resolveCommand).toHaveBeenCalledWith(
			expect.any(Array),
			"/opt/homebrew/bin:/usr/local/bin:/usr/bin",
		);
	});

	it("launches an editor detached with arguments kept separate from the file path", async () => {
		const launchDetached = vi.fn(async () => undefined);
		const service = new ExternalEditorService({
			resolveCommand: async () => "/Applications/Kiro.app/Contents/MacOS/kiro",
			launchDetached,
		});

		await service.open("kiro", "/workspace/project; echo unsafe.ts");

		expect(launchDetached).toHaveBeenCalledWith("/Applications/Kiro.app/Contents/MacOS/kiro", [
			"ide",
			"/workspace/project; echo unsafe.ts",
		]);
	});

	it("reports unavailable editors and launch failures as expected feature errors", async () => {
		const unavailable = new ExternalEditorService({
			resolveCommand: async () => null,
			launchDetached: vi.fn(),
		});
		await expect(unavailable.open("vscode", "/workspace/file.ts")).rejects.toMatchObject({
			code: "BUSINESS",
			message: "VS Code is not available.",
		});

		const failing = new ExternalEditorService({
			resolveCommand: async () => "/usr/local/bin/code",
			launchDetached: async () => {
				throw new Error("spawn failed");
			},
		});
		await expect(failing.open("vscode", "/workspace/file.ts")).rejects.toMatchObject({
			code: "BUSINESS",
			message: "Could not open the file in VS Code.",
		});
	});

	it("falls back to macOS app bundles and JetBrains Toolbox scripts when commands are not on PATH", async () => {
		const files = new Set([
			"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
			"/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code-insiders",
			"/Users/dev/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
			"/Applications/Zed.app/Contents/MacOS/cli",
			"/Applications/PyCharm 2025.1.app/Contents/MacOS/pycharm",
			"/Users/dev/Library/Application Support/JetBrains/Toolbox/scripts/idea1",
		]);
		const dirs: Record<string, string[]> = {
			"/Applications": [
				"Visual Studio Code.app",
				"Visual Studio Code - Insiders.app",
				"Zed.app",
				"PyCharm 2025.1.app",
			],
			"/Users/dev/Applications": ["Cursor.app"],
			"/Users/dev/Library/Application Support/JetBrains/Toolbox/scripts": ["idea1"],
		};
		const launchDetached = vi.fn(async () => undefined);
		const service = new ExternalEditorService({
			platform: "darwin",
			env: { HOME: "/Users/dev", PATH: "" },
			resolvePathCommand: async () => null,
			readDirectory: async (dir) => dirs[dir] ?? [],
			isExecutable: async (filePath) => files.has(filePath),
			launchDetached,
		});

		await expect(service.listAvailable()).resolves.toEqual([
			"cursor",
			"vscode",
			"vscode-insiders",
			"zed",
			"idea",
			"pycharm",
		]);

		await service.open("vscode", "/workspace/app.ts");
		expect(launchDetached).toHaveBeenCalledWith(
			"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
			["/workspace/app.ts"],
		);
	});

	it("does not match VS Code Insiders bundle as stable VS Code on macOS", async () => {
		const files = new Set([
			"/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code-insiders",
		]);
		const service = new ExternalEditorService({
			platform: "darwin",
			env: { HOME: "/Users/dev", PATH: "" },
			resolvePathCommand: async () => null,
			readDirectory: async (dir) =>
				dir === "/Applications" ? ["Visual Studio Code - Insiders.app"] : [],
			isExecutable: async (filePath) => files.has(filePath),
			launchDetached: vi.fn(),
		});

		await expect(service.listAvailable()).resolves.toEqual(["vscode-insiders"]);
	});

	it("falls back to Windows install directories and JetBrains Toolbox scripts", async () => {
		const files = new Set([
			"C:\\Users\\dev\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code.cmd",
			"C:\\Users\\dev\\AppData\\Local\\Programs\\Zed\\bin\\zed.exe",
			"C:\\Program Files\\JetBrains\\IntelliJ IDEA 2025.1\\bin\\idea64.exe",
			"C:\\Users\\dev\\AppData\\Local\\JetBrains\\Toolbox\\scripts\\pycharm.cmd",
		]);
		const dirs: Record<string, string[]> = {
			"C:\\Program Files\\JetBrains": ["IntelliJ IDEA 2025.1"],
			"C:\\Users\\dev\\AppData\\Local\\JetBrains\\Toolbox\\scripts": ["pycharm.cmd"],
		};
		const service = new ExternalEditorService({
			platform: "win32",
			env: {
				LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local",
				ProgramFiles: "C:\\Program Files",
				PATH: "",
			},
			resolvePathCommand: async () => null,
			readDirectory: async (dir) => dirs[dir] ?? [],
			isExecutable: async (filePath) => files.has(filePath),
			launchDetached: vi.fn(),
		});

		await expect(service.listAvailable()).resolves.toEqual(["vscode", "zed", "idea", "pycharm"]);
	});

	it("falls back to common Linux install directories and JetBrains Toolbox scripts", async () => {
		const files = new Set([
			"/snap/bin/code",
			"/home/dev/.local/bin/zeditor",
			"/home/dev/.local/share/JetBrains/Toolbox/scripts/webstorm",
		]);
		const service = new ExternalEditorService({
			platform: "linux",
			env: { HOME: "/home/dev", PATH: "" },
			resolvePathCommand: async () => null,
			readDirectory: async () => [],
			isExecutable: async (filePath) => files.has(filePath),
			launchDetached: vi.fn(),
		});

		await expect(service.listAvailable()).resolves.toEqual(["vscode", "zed", "webstorm"]);
	});

	it("omits Kiro's CLI subcommand when launching an app-bundle fallback", async () => {
		const macLaunch = vi.fn(async () => undefined);
		const macService = new ExternalEditorService({
			platform: "darwin",
			env: { HOME: "/Users/dev", PATH: "" },
			resolvePathCommand: async () => null,
			readDirectory: async (dir) => (dir === "/Applications" ? ["Kiro.app"] : []),
			isExecutable: async (filePath) =>
				filePath === "/Applications/Kiro.app/Contents/Resources/app/bin/code",
			launchDetached: macLaunch,
		});

		await macService.open("kiro", "/workspace/app.ts");
		expect(macLaunch).toHaveBeenCalledWith(
			"/Applications/Kiro.app/Contents/Resources/app/bin/code",
			["/workspace/app.ts"],
		);

		const winLaunch = vi.fn(async () => undefined);
		const winService = new ExternalEditorService({
			platform: "win32",
			env: { LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local", PATH: "" },
			resolvePathCommand: async () => null,
			readDirectory: async () => [],
			isExecutable: async (filePath) =>
				filePath === "C:\\Users\\dev\\AppData\\Local\\Programs\\Kiro\\bin\\code.cmd",
			launchDetached: winLaunch,
		});

		await winService.open("kiro", "C:\\workspace\\app.ts");
		expect(winLaunch).toHaveBeenCalledWith(
			"C:\\Users\\dev\\AppData\\Local\\Programs\\Kiro\\bin\\code.cmd",
			["C:\\workspace\\app.ts"],
		);
	});
});
