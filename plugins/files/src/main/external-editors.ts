import { access, constants, readdir, stat } from "node:fs/promises";
import path from "node:path";

import { spawn } from "cross-spawn";
import which from "which";

import { KernelError } from "@kilo-desktop/kernel";

import { EXTERNAL_EDITORS, type ExternalEditorId } from "../contracts/models";

type ExternalEditorDefinition = (typeof EXTERNAL_EDITORS)[number];

interface ResolvedEditorCommand {
	readonly command: string;
	readonly useBaseArgs: boolean;
}

const JETBRAINS_EDITORS = new Set<ExternalEditorId>([
	"idea",
	"aqua",
	"clion",
	"datagrip",
	"dataspell",
	"goland",
	"phpstorm",
	"pycharm",
	"rider",
	"rubymine",
	"rustrover",
	"webstorm",
]);

const INSTALL_NAMES: Partial<Record<ExternalEditorId, readonly string[]>> = {
	vscode: ["Visual Studio Code"],
	"vscode-insiders": ["Visual Studio Code - Insiders"],
	// `Antigravity.app` is the separate Hub, not the IDE.
	antigravity: ["Antigravity IDE"],
	idea: ["IntelliJ IDEA", "IntelliJ IDEA CE", "IntelliJ IDEA Ultimate"],
	pycharm: ["PyCharm", "PyCharm CE"],
	rider: ["Rider", "JetBrains Rider"],
};

// Prefix-only matches could select Insiders when resolving stable VS Code.
function isVersionedBundle(entry: string, name: string): boolean {
	if (!entry.startsWith(`${name} `) || !entry.endsWith(".app")) return false;
	return /^\d[\d.]*$/u.test(entry.slice(name.length + 1, -".app".length));
}

export interface ExternalEditorServiceOptions {
	readonly resolveCommand?: (
		commands: readonly string[],
		searchPath: string | undefined,
	) => Promise<string | null>;
	readonly resolvePathCommand?: (
		commands: readonly string[],
		searchPath: string | undefined,
	) => Promise<string | null>;
	readonly launchDetached?: (command: string, args: readonly string[]) => Promise<void>;
	readonly platform?: NodeJS.Platform;
	readonly env?: NodeJS.ProcessEnv;
	readonly readDirectory?: (directory: string) => Promise<readonly string[]>;
	readonly isExecutable?: (filePath: string) => Promise<boolean>;
}

async function resolveFirstCommand(
	commands: readonly string[],
	searchPath: string | undefined,
): Promise<string | null> {
	for (const command of commands) {
		const resolved = await which(command, { nothrow: true, path: searchPath });
		if (resolved) return resolved;
	}
	return null;
}

async function readDirectorySafe(directory: string): Promise<readonly string[]> {
	try {
		return await readdir(directory);
	} catch {
		return [];
	}
}

async function isExecutableFile(filePath: string, platform: NodeJS.Platform): Promise<boolean> {
	try {
		const metadata = await stat(filePath);
		if (!metadata.isFile()) return false;
		if (platform !== "win32") {
			await access(filePath, constants.X_OK);
		}
		return true;
	} catch {
		return false;
	}
}

function launchDetached(command: string, args: readonly string[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, [...args], {
			detached: true,
			stdio: "ignore",
			windowsHide: true,
		});
		child.once("error", reject);
		child.once("spawn", () => {
			child.removeListener("error", reject);
			child.unref();
			resolve();
		});
	});
}

async function fallbackCandidates(
	editor: ExternalEditorDefinition,
	platform: NodeJS.Platform,
	env: NodeJS.ProcessEnv,
	listDir: (directory: string) => Promise<readonly string[]>,
): Promise<ResolvedEditorCommand[]> {
	const pathImpl = platform === "win32" ? path.win32 : path.posix;
	const home = env["HOME"];
	const names = INSTALL_NAMES[editor.id] ?? [editor.label];
	const primaryCommand = editor.commands[0];
	const jetbrains = JETBRAINS_EDITORS.has(editor.id);
	const candidates: ResolvedEditorCommand[] = [];
	const push = (command: string, useBaseArgs: boolean) => {
		candidates.push({ command, useBaseArgs });
	};
	let toolbox: { readonly dir: string; readonly suffix: string } | undefined;

	if (platform === "darwin") {
		const roots = [...(home ? [pathImpl.join(home, "Applications")] : []), "/Applications"];
		const rootEntries = await Promise.all(roots.map((root) => listDir(root)));
		for (const [index, root] of roots.entries()) {
			const entries = rootEntries[index] ?? [];
			const bundles = new Set(names.map((name) => `${name}.app`));
			for (const entry of entries) {
				if (names.some((name) => entry === `${name}.app` || isVersionedBundle(entry, name))) {
					bundles.add(entry);
				}
			}
			for (const bundle of bundles) {
				const contents = pathImpl.join(root, bundle, "Contents");
				if (jetbrains || editor.id === "zed") {
					push(
						pathImpl.join(contents, "MacOS", editor.id === "zed" ? "cli" : primaryCommand),
						false,
					);
				} else {
					// App-bundle CLI wrappers launch the IDE directly and do not take CLI-only subcommands like Kiro's `ide`.
					push(pathImpl.join(contents, "Resources/app/bin", primaryCommand), false);
					push(pathImpl.join(contents, "Resources/app/bin/code"), false);
				}
			}
		}
		if (home && jetbrains) {
			toolbox = {
				dir: pathImpl.join(home, "Library/Application Support/JetBrains/Toolbox/scripts"),
				suffix: "",
			};
			push(pathImpl.join(toolbox.dir, primaryCommand), false);
		}
	} else if (platform === "win32") {
		const localAppData = env["LOCALAPPDATA"];
		const roots = [
			...(localAppData ? [pathImpl.join(localAppData, "Programs")] : []),
			...[env["ProgramFiles"], env["ProgramFiles(x86)"], env["ProgramW6432"]].filter(
				(root): root is string => Boolean(root),
			),
		];
		if (jetbrains) {
			if (localAppData) {
				toolbox = {
					dir: pathImpl.join(localAppData, "JetBrains/Toolbox/scripts"),
					suffix: ".cmd",
				};
				push(pathImpl.join(toolbox.dir, `${primaryCommand}.cmd`), false);
			}
			const directories = roots.flatMap((root) => [root, pathImpl.join(root, "JetBrains")]);
			const dirEntries = await Promise.all(directories.map((directory) => listDir(directory)));
			for (const [index, directory] of directories.entries()) {
				const entries = dirEntries[index] ?? [];
				for (const entry of entries) {
					if (names.some((name) => entry === name || entry.startsWith(`${name} `))) {
						push(pathImpl.join(directory, entry, "bin", `${primaryCommand}64.exe`), false);
						push(pathImpl.join(directory, entry, "bin", `${primaryCommand}.exe`), false);
					}
				}
			}
		} else {
			const folderName =
				editor.id === "vscode"
					? "Microsoft VS Code"
					: editor.id === "vscode-insiders"
						? "Microsoft VS Code Insiders"
						: editor.label;
			for (const root of roots) {
				push(pathImpl.join(root, folderName, "resources/app/bin", `${primaryCommand}.cmd`), false);
				push(pathImpl.join(root, folderName, "resources/app/bin/code.cmd"), false);
				push(pathImpl.join(root, folderName, "bin", `${primaryCommand}.cmd`), false);
				push(pathImpl.join(root, folderName, "bin/code.cmd"), false);
				if (editor.id === "zed") {
					push(pathImpl.join(root, folderName, "bin", "zed.exe"), false);
					push(pathImpl.join(root, folderName, "zed.exe"), false);
				}
			}
		}
	} else if (platform === "linux") {
		const dirs = [
			...(home ? [pathImpl.join(home, ".local/bin")] : []),
			"/usr/local/bin",
			"/usr/bin",
			"/snap/bin",
		];
		const dataHome = env["XDG_DATA_HOME"] || (home ? pathImpl.join(home, ".local/share") : "");
		if (jetbrains && dataHome) {
			toolbox = { dir: pathImpl.join(dataHome, "JetBrains/Toolbox/scripts"), suffix: "" };
			dirs.push(toolbox.dir);
		}
		for (const dir of dirs) {
			for (const command of editor.commands) {
				push(pathImpl.join(dir, command), true);
			}
		}
	}

	if (toolbox) {
		// Toolbox names a launch script `idea1`, `idea2`, ... while `idea` is taken, and keeps
		// that name after the other install is removed. Try these after every canonical candidate.
		const { dir, suffix } = toolbox;
		const entries = await listDir(dir);
		candidates.push(
			...entries
				.filter(
					(entry) =>
						entry.startsWith(primaryCommand) &&
						entry.endsWith(suffix) &&
						/^\d+$/u.test(entry.slice(primaryCommand.length, entry.length - suffix.length)),
				)
				.toSorted((a, b) => a.length - b.length || a.localeCompare(b))
				.map((entry) => ({ command: pathImpl.join(dir, entry), useBaseArgs: false })),
		);
	}

	return candidates;
}

/**
 * Owns discovery and detached launching for supported external editors.
 * Checks `PATH` first, then falls back to platform-standard install locations
 * (macOS `.app` bundles, Windows Programs directories, Linux bin paths, and
 * JetBrains Toolbox scripts) so editors installed without CLI shims still work.
 */
export class ExternalEditorService {
	private readonly overrideResolveCommand:
		| ((commands: readonly string[], searchPath: string | undefined) => Promise<string | null>)
		| undefined;
	private readonly resolvePathCommand: (
		commands: readonly string[],
		searchPath: string | undefined,
	) => Promise<string | null>;
	private readonly launchDetached: (command: string, args: readonly string[]) => Promise<void>;
	private readonly platform: NodeJS.Platform;
	private readonly envOverride: NodeJS.ProcessEnv | undefined;
	private readonly readDirectory: (directory: string) => Promise<readonly string[]>;
	private readonly isExecutable: (filePath: string) => Promise<boolean>;

	constructor(options: ExternalEditorServiceOptions = {}) {
		this.platform = options.platform ?? process.platform;
		this.overrideResolveCommand = options.resolveCommand;
		this.resolvePathCommand = options.resolvePathCommand ?? resolveFirstCommand;
		this.launchDetached = options.launchDetached ?? launchDetached;
		this.envOverride = options.env;
		this.readDirectory = options.readDirectory ?? readDirectorySafe;
		this.isExecutable =
			options.isExecutable ?? ((filePath) => isExecutableFile(filePath, this.platform));
	}

	private currentEnv(): NodeJS.ProcessEnv {
		return this.envOverride ?? process.env;
	}

	private async resolveEditor(
		editor: ExternalEditorDefinition,
		listDir: (directory: string) => Promise<readonly string[]>,
	): Promise<ResolvedEditorCommand | null> {
		const env = this.currentEnv();
		const searchPath = env["PATH"];
		if (this.overrideResolveCommand) {
			const command = await this.overrideResolveCommand(editor.commands, searchPath);
			return command ? { command, useBaseArgs: true } : null;
		}
		const fromPath = await this.resolvePathCommand(editor.commands, searchPath);
		if (fromPath) return { command: fromPath, useBaseArgs: true };

		const candidates = await fallbackCandidates(editor, this.platform, env, listDir);
		for (const candidate of candidates) {
			if (await this.isExecutable(candidate.command)) return candidate;
		}
		return null;
	}

	async listAvailable(): Promise<ExternalEditorId[]> {
		const dirCache = new Map<string, Promise<readonly string[]>>();
		const listDir = (directory: string) => {
			let pending = dirCache.get(directory);
			if (!pending) {
				pending = this.readDirectory(directory);
				dirCache.set(directory, pending);
			}
			return pending;
		};
		const availability = await Promise.all(
			EXTERNAL_EDITORS.map(async (editor) => ({
				id: editor.id,
				available: (await this.resolveEditor(editor, listDir)) !== null,
			})),
		);
		return availability.filter(({ available }) => available).map(({ id }) => id);
	}

	async open(editor: ExternalEditorId, targetPath: string): Promise<void> {
		const definition = EXTERNAL_EDITORS.find(({ id }) => id === editor);
		if (!definition) {
			throw new KernelError("VALIDATION", "Unknown external editor.");
		}
		const resolved = await this.resolveEditor(definition, this.readDirectory);
		if (!resolved) {
			throw new KernelError("BUSINESS", `${definition.label} is not available.`);
		}
		const baseArgs = resolved.useBaseArgs && "baseArgs" in definition ? definition.baseArgs : [];
		try {
			await this.launchDetached(resolved.command, [...baseArgs, targetPath]);
		} catch {
			throw new KernelError("BUSINESS", `Could not open the file in ${definition.label}.`);
		}
	}
}
