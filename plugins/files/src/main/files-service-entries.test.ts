import {
	link,
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { FilesService, storedEntryName } from "./files-service";

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
	const directory = await realpath(await mkdtemp(path.join(tmpdir(), "files-entries-")));
	temporaryDirectories.push(directory);
	return directory;
}

afterEach(async () => {
	await Promise.all(
		temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })),
	);
});

async function setUp(options: { authorized?: boolean } = {}) {
	const workspace = await temporaryDirectory();
	await mkdir(path.join(workspace, "src", "lib"), { recursive: true });
	await writeFile(path.join(workspace, "src", "a.ts"), "a");
	await writeFile(path.join(workspace, "src", "taken.ts"), "taken");
	await writeFile(path.join(workspace, "src", "lib", "b.ts"), "b");
	const trash = vi.fn(async (_path: string) => undefined);
	const service = new FilesService({
		authorize: async () => {
			if (options.authorized === false) throw new Error("not registered");
		},
		gitStatus: async () => null,
		trash,
	});
	return { workspace, service, trash };
}

const exists = (target: string) =>
	lstat(target).then(
		() => true,
		() => false,
	);

describe("FilesService renaming", () => {
	it("renames a file inside its folder and gives its new path", async () => {
		const { workspace, service } = await setUp();

		await expect(service.rename(workspace, "src/a.ts", "renamed.ts")).resolves.toEqual({
			relativePath: "src/renamed.ts",
		});
		await expect(readFile(path.join(workspace, "src", "renamed.ts"), "utf8")).resolves.toBe("a");
		await expect(exists(path.join(workspace, "src", "a.ts"))).resolves.toBe(false);
	});

	it("renames a folder with what it holds", async () => {
		const { workspace, service } = await setUp();

		await expect(service.rename(workspace, "src/lib", "core")).resolves.toEqual({
			relativePath: "src/core",
		});
		await expect(readFile(path.join(workspace, "src", "core", "b.ts"), "utf8")).resolves.toBe("b");
	});

	it("changes only the case of a name", async () => {
		const { workspace, service } = await setUp();

		await expect(service.rename(workspace, "src/a.ts", "A.ts")).resolves.toEqual({
			relativePath: "src/A.ts",
		});
		await expect(readFile(path.join(workspace, "src", "A.ts"), "utf8")).resolves.toBe("a");
	});

	it("refuses a name taken by another hard link to the same file, and leaves both", async () => {
		const { workspace, service } = await setUp();
		await link(path.join(workspace, "src", "a.ts"), path.join(workspace, "src", "b.ts"));

		await expect(service.rename(workspace, "src/a.ts", "b.ts")).rejects.toMatchObject({
			code: "VALIDATION",
			message: expect.stringContaining("already exists"),
		});
		await expect(exists(path.join(workspace, "src", "a.ts"))).resolves.toBe(true);
		await expect(exists(path.join(workspace, "src", "b.ts"))).resolves.toBe(true);
	});

	it("refuses a name already taken, and leaves both files", async () => {
		const { workspace, service } = await setUp();

		await expect(service.rename(workspace, "src/a.ts", "taken.ts")).rejects.toMatchObject({
			code: "VALIDATION",
			message: expect.stringContaining("already exists"),
		});
		await expect(readFile(path.join(workspace, "src", "taken.ts"), "utf8")).resolves.toBe("taken");
		await expect(readFile(path.join(workspace, "src", "a.ts"), "utf8")).resolves.toBe("a");
	});

	it.each(["", " ", ".", "..", "x/y.ts", "x\\y.ts", "bad\nname"])(
		"refuses the name %j",
		async (newName) => {
			const { workspace, service } = await setUp();
			await expect(service.rename(workspace, "src/a.ts", newName)).rejects.toMatchObject({
				code: "VALIDATION",
			});
		},
	);

	it("refuses paths outside the folder or missing", async () => {
		const { workspace, service } = await setUp();

		await expect(service.rename(workspace, "../a.ts", "b.ts")).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(service.rename(workspace, "src/missing.ts", "b.ts")).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	it("refuses an entry reached through a symlink leaving the folder", async () => {
		const { workspace, service } = await setUp();
		const outside = await temporaryDirectory();
		await writeFile(path.join(outside, "secret.txt"), "secret");
		await symlink(outside, path.join(workspace, "escape"));

		await expect(service.rename(workspace, "escape/secret.txt", "x.txt")).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(exists(path.join(outside, "secret.txt"))).resolves.toBe(true);
	});

	it("renames a symlink itself, not what it points at", async () => {
		const { workspace, service } = await setUp();
		await symlink(path.join(workspace, "src", "a.ts"), path.join(workspace, "link.ts"));

		await service.rename(workspace, "link.ts", "alias.ts");

		expect((await lstat(path.join(workspace, "alias.ts"))).isSymbolicLink()).toBe(true);
		await expect(exists(path.join(workspace, "src", "a.ts"))).resolves.toBe(true);
	});

	it("refuses a folder that isn't registered", async () => {
		const { workspace, service } = await setUp({ authorized: false });
		await expect(service.rename(workspace, "src/a.ts", "b.ts")).rejects.toBeDefined();
		await expect(exists(path.join(workspace, "src", "a.ts"))).resolves.toBe(true);
	});
});

describe("FilesService trashing", () => {
	it("hands a file or folder inside the folder to the trash", async () => {
		const { workspace, service, trash } = await setUp();

		await expect(service.trash(workspace, "src/a.ts")).resolves.toEqual({ trashed: true });
		await service.trash(workspace, "src/lib");

		expect(trash.mock.calls.map(([target]) => target)).toEqual([
			path.join(workspace, "src", "a.ts"),
			path.join(workspace, "src", "lib"),
		]);
	});

	it("refuses missing paths, paths outside the folder and unregistered folders", async () => {
		const { workspace, service, trash } = await setUp();
		const outside = await temporaryDirectory();
		await writeFile(path.join(outside, "secret.txt"), "secret");
		await symlink(outside, path.join(workspace, "escape"));

		await expect(service.trash(workspace, "src/missing.ts")).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await expect(service.trash(workspace, "../x")).rejects.toMatchObject({ code: "VALIDATION" });
		await expect(service.trash(workspace, "escape/secret.txt")).rejects.toMatchObject({
			code: "VALIDATION",
		});
		const unregistered = await setUp({ authorized: false });
		await expect(
			unregistered.service.trash(unregistered.workspace, "src/a.ts"),
		).rejects.toBeDefined();
		expect(trash).not.toHaveBeenCalled();
		expect(unregistered.trash).not.toHaveBeenCalled();
	});

	it("says trashing is unavailable without a trash", async () => {
		const workspace = await temporaryDirectory();
		await writeFile(path.join(workspace, "a.ts"), "a");
		const service = new FilesService({
			authorize: async () => undefined,
			gitStatus: async () => null,
		});

		await expect(service.trash(workspace, "a.ts")).rejects.toMatchObject({ code: "UNAVAILABLE" });
	});
});

describe("FilesService protected entries", () => {
	async function setUpProtected() {
		const setup = await setUp();
		const { workspace } = setup;
		await mkdir(path.join(workspace, ".git"), { recursive: true });
		await writeFile(path.join(workspace, ".git", "config"), "[core]");
		await mkdir(path.join(workspace, "src", ".git"), { recursive: true });
		await mkdir(path.join(workspace, ".kilo", "worktrees", "feature"), { recursive: true });
		await writeFile(path.join(workspace, ".kilo", "worktrees", "feature", "a.ts"), "a");
		return setup;
	}

	const PROTECTED = [
		".",
		"./.",
		".git",
		".git/config",
		"src/.git",
		".kilo/worktrees",
		".kilo/worktrees/feature/a.ts",
	];

	it.each(PROTECTED)("refuses to rename %j", async (relativePath) => {
		const { workspace, service } = await setUpProtected();

		await expect(service.rename(workspace, relativePath, "moved")).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(exists(path.join(workspace, "moved"))).resolves.toBe(false);
		await expect(exists(path.join(workspace, "src", "a.ts"))).resolves.toBe(true);
		await expect(exists(path.join(workspace, ".git", "config"))).resolves.toBe(true);
		await expect(
			exists(path.join(workspace, ".kilo", "worktrees", "feature", "a.ts")),
		).resolves.toBe(true);
	});

	it.each(PROTECTED)("refuses to trash %j", async (relativePath) => {
		const { workspace, service, trash } = await setUpProtected();

		await expect(service.trash(workspace, relativePath)).rejects.toMatchObject({
			code: "VALIDATION",
		});
		expect(trash).not.toHaveBeenCalled();
	});

	it("refuses to rename an entry to .git", async () => {
		const { workspace, service } = await setUp();

		await expect(service.rename(workspace, "src/lib", ".git")).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(exists(path.join(workspace, "src", "lib"))).resolves.toBe(true);
	});
});

describe("FilesService Windows entry names", () => {
	async function setUpWindows() {
		const setup = await setUp();
		const service = new FilesService({
			authorize: async () => undefined,
			gitStatus: async () => null,
			trash: setup.trash,
			platform: "win32",
		});
		return { ...setup, service };
	}

	it.each([".. ", ". ", ".git.", ".git ", ".kilo/worktrees.", "src./a.ts", "src/a.ts:stream"])(
		"refuses to trash or rename %j, which Win32 would read as another entry",
		async (relativePath) => {
			const { workspace, service, trash } = await setUpWindows();

			await expect(service.trash(workspace, relativePath)).rejects.toMatchObject({
				code: "VALIDATION",
			});
			await expect(service.rename(workspace, relativePath, "moved")).rejects.toMatchObject({
				code: "VALIDATION",
			});
			expect(trash).not.toHaveBeenCalled();
		},
	);

	it.each(["a:b.ts", "x.", "x ", "CON", "nul.txt", "COM1", "a?.ts", "a|b"])(
		"refuses to rename to %j",
		async (newName) => {
			const { workspace, service } = await setUpWindows();

			await expect(service.rename(workspace, "src/a.ts", newName)).rejects.toMatchObject({
				code: "VALIDATION",
			});
			await expect(exists(path.join(workspace, "src", "a.ts"))).resolves.toBe(true);
		},
	);

	it("still renames to an ordinary name", async () => {
		const { workspace, service } = await setUpWindows();

		await expect(service.rename(workspace, "src/a.ts", "console.ts")).resolves.toEqual({
			relativePath: "src/console.ts",
		});
	});
});

describe("storedEntryName", () => {
	it("prefers the exact name, else the one case- or Unicode-equal name", () => {
		expect(storedEntryName(["a.ts", "A.ts"], "A.ts")).toBe("A.ts");
		expect(storedEntryName(["worktrees"], "WorkTrees")).toBe("worktrees");
		expect(storedEntryName(["cafe\u0301.ts"], "caf\u00e9.ts")).toBe("cafe\u0301.ts");
	});

	it("finds nothing for a name the folder doesn't list, as for an 8.3 alias", () => {
		expect(storedEntryName(["worktrees"], "WORKTR~1")).toBeNull();
		expect(storedEntryName(["a.ts", "A.TS"], "a.Ts")).toBeNull();
	});
});

describe("FilesService entry names as stored", () => {
	it("acts on the entry under the name its folder lists", async () => {
		const { workspace, service, trash } = await setUp();
		const caseInsensitive = await exists(path.join(workspace, "SRC", "A.TS"));
		if (!caseInsensitive) return;

		await service.trash(workspace, "SRC/A.TS");

		expect(trash).toHaveBeenCalledWith(path.join(workspace, "src", "a.ts"));
	});

	it("judges a case variant of a protected entry as that entry", async () => {
		const { workspace, service, trash } = await setUp();
		await mkdir(path.join(workspace, ".kilo", "worktrees"), { recursive: true });
		if (!(await exists(path.join(workspace, ".kilo", "WORKTREES")))) return;

		await expect(service.trash(workspace, ".kilo/WORKTREES")).rejects.toMatchObject({
			code: "VALIDATION",
		});
		expect(trash).not.toHaveBeenCalled();
	});
});

describe("FilesService entry paths", () => {
	it("resolves files and folders inside the folder, for external editors", async () => {
		const { workspace, service } = await setUp();

		await expect(service.resolveEntryPath(workspace, "src/lib")).resolves.toBe(
			path.join(workspace, "src", "lib"),
		);
		await expect(service.resolveEntryPath(workspace, "src/a.ts")).resolves.toBe(
			path.join(workspace, "src", "a.ts"),
		);
		await expect(service.resolveEntryPath(workspace, "src/missing")).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});
});
