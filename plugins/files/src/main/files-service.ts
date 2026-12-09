import { createHash } from "node:crypto";
import fs from "node:fs";
import { lstat, open, readdir, realpath, rename, stat } from "node:fs/promises";
import path from "node:path";

import { writeFile as atomicWriteFile } from "atomically";
import { globbyStream, type Options as GlobbyOptions } from "globby";

import { KernelError } from "@kilo-desktop/kernel";

import {
	type BinaryTableFormat,
	type FileGitStatusEntry,
	type FileLinkResolution,
	FILE_LINK_MATCH_LIMIT,
	type FileReadResult,
	TABLE_LIMIT_BYTES,
} from "../contracts/models";

const DEFAULT_SCAN_LIMIT = 25_000;
const DEFAULT_RESOLVE_SCAN_LIMIT = 1000;
/**
 * Walks that look for project files (link lookups, `@` mention lists) pair these with
 * `gitignore: true`, so dependency and environment trees such as `node_modules` or
 * `.venv` never use up the scan limit. Worktrees live under `{repo}/.kilo/worktrees`; anchoring that ignore to the walk root
 * keeps a main repo's search out of its worktrees and a worktree's out of nested ones.
 */
const PROJECT_WALK_IGNORES = ["**/.git/**", ".kilo/worktrees/**"];
const GLOB_SPECIAL_CHARACTERS = /[[\]()*?!{}]/gu;
const DEFAULT_TEXT_LIMIT_BYTES = 1024 * 1024;
const DEFAULT_IMAGE_LIMIT_BYTES = 10 * 1024 * 1024;

const IMAGE_TYPES = new Map<string, string>([
	[".avif", "image/avif"],
	[".gif", "image/gif"],
	[".ico", "image/x-icon"],
	[".jpeg", "image/jpeg"],
	[".jpg", "image/jpeg"],
	[".png", "image/png"],
	[".svg", "image/svg+xml"],
	[".webp", "image/webp"],
]);

const DEFERRED_PREVIEW_EXTENSIONS = new Set([".htm", ".html", ".pdf"]);

/** Filesystem module used for the workspace scan; injectable as a test seam. */
type FileSystem = typeof fs;

// Arrow IPC files/Feather are deliberately absent: Sift's binary loader only
// accepts uncompressed Arrow IPC streams, which have no reliable extension.
const BINARY_TABLE_TYPES = new Map<string, BinaryTableFormat>([[".parquet", "parquet"]]);

const PARQUET_MAGIC = Buffer.from("PAR1", "latin1");

function hasTableMagic(format: BinaryTableFormat, contents: Buffer): boolean {
	switch (format) {
		case "parquet":
			return (
				contents.byteLength >= PARQUET_MAGIC.byteLength * 2 &&
				contents.subarray(0, PARQUET_MAGIC.byteLength).equals(PARQUET_MAGIC) &&
				contents.subarray(-PARQUET_MAGIC.byteLength).equals(PARQUET_MAGIC)
			);
	}
}

export interface FilesServiceOptions {
	readonly authorize: (canonicalWorkspaceDirectory: string) => Promise<void>;
	/**
	 * Best-effort git status lookup (already gated on the workspace being a
	 * git worktree root). Runs only after `authorize`, so renderer-supplied
	 * directories are authorized before any git probe. Implementations may
	 * reject; the service degrades a rejected lookup to `null`.
	 */
	readonly gitStatus: (canonicalWorkspaceDirectory: string) => Promise<FileGitStatusEntry[] | null>;
	readonly scanLimit?: number;
	readonly textLimitBytes?: number;
	readonly imageLimitBytes?: number;
	/**
	 * Filesystem module backing the workspace scan (defaults to `node:fs`).
	 * Test seam: lets the scan's traversal-error handling run without real
	 * POSIX permission bits.
	 */
	readonly fileSystem?: FileSystem;
	readonly tableLimitBytes?: number;
	/** Maximum basename hits collected per link lookup before the search reports truncation. */
	readonly resolveScanLimit?: number;
	/** Moves an authorized absolute path to the OS trash; without it `trash` is unavailable. */
	readonly trash?: (absolutePath: string) => Promise<void>;
	/** Whose entry-name rules apply (defaults to the host's); a test seam for the Windows rules. */
	readonly platform?: NodeJS.Platform;
}

function sha256(contents: Uint8Array): string {
	return createHash("sha256").update(contents).digest("hex");
}

function inside(root: string, target: string): boolean {
	const relative = path.relative(root, target);
	return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function validRelativePath(relativePath: string): boolean {
	if (
		path.isAbsolute(relativePath) ||
		path.posix.isAbsolute(relativePath) ||
		path.win32.isAbsolute(relativePath)
	) {
		return false;
	}
	const segments = relativePath.split(/[\\/]+/u);
	return segments.length > 0 && segments.every((segment) => segment !== "" && segment !== "..");
}

// oxlint-disable-next-line no-control-regex -- control characters are what it rejects
const WINDOWS_FORBIDDEN_CHARACTERS = /[<>:"|?*\u0000-\u001f]/u;
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?$/iu;

/**
 * Win32 path APIs drop a name's trailing dots and spaces (`.git.` opens
 * `.git`, `.. ` climbs out), read `:` as an alternate data stream and map
 * device names (`CON`, `nul.txt`) to devices, while Node's path functions
 * take them literally. Such a name is refused rather than reinterpreted.
 */
function isAmbiguousWindowsName(name: string): boolean {
	return (
		/[. ]$/u.test(name) ||
		WINDOWS_FORBIDDEN_CHARACTERS.test(name) ||
		WINDOWS_RESERVED_NAME.test(name)
	);
}

function validEntryName(name: string, platform: NodeJS.Platform): boolean {
	if (name.trim() === "" || name === "." || name === ".." || /[\\/\r\n\0]/u.test(name)) {
		return false;
	}
	return platform !== "win32" || !isAmbiguousWindowsName(name);
}

function isProtectedEntry(root: string, target: string, platform: NodeJS.Platform): boolean {
	const relative = path.relative(root, target);
	if (relative === "") return true;
	// Lower-cased: on case-insensitive filesystems `.GIT` is `.git`.
	const segments = relative
		.toLowerCase()
		.split(path.sep)
		.map((segment) => (platform === "win32" ? segment.replace(/[. ]+$/u, "") : segment));
	return segments.includes(".git") || (segments[0] === ".kilo" && segments[1] === "worktrees");
}

const comparableName = (name: string) => name.normalize("NFC").toLowerCase();

/**
 * The name `requested` has among a folder's `names` (its entries as stored):
 * itself, else the one entry equal to it under case and Unicode folding;
 * null when neither, as for a Windows 8.3 alias (`WORKTR~1`), which never
 * appears in a listing. Callers have already seen `requested` exist.
 */
export function storedEntryName(names: readonly string[], requested: string): string | null {
	if (names.includes(requested)) return requested;
	const key = comparableName(requested);
	const matches = names.filter((name) => comparableName(name) === key);
	return matches.length === 1 ? matches[0]! : null;
}

function normalizeLinkPath(relativePath: string): string {
	return relativePath.replaceAll("\\", "/").replace(/^(?:\.\/)+/u, "");
}

/** Escapes glob metacharacters with character classes, which globby honours on every platform. */
function escapeGlobSegment(segment: string): string {
	return segment.replace(GLOB_SPECIAL_CHARACTERS, (character) => `[${character}]`);
}

function isSuffixLinkMatch(candidate: string, linkPath: string): boolean {
	return candidate === linkPath || candidate.endsWith(`/${linkPath}`);
}

function byPathLengthThenName(left: string, right: string): number {
	return left.length - right.length || left.localeCompare(right);
}

interface ScanResult {
	readonly paths: string[];
	readonly truncated: boolean;
}

function featureErrorForFilesystem(error: unknown, message: string): KernelError {
	if (error instanceof KernelError) return error;
	if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
		return new KernelError("NOT_FOUND", "File not found.");
	}
	return new KernelError("VALIDATION", message);
}

/**
 * Owns the security boundary between a renderer-requested workspace/path and
 * the host filesystem. Every operation re-authorizes and canonicalizes its
 * root, and every file target is checked after realpath so symlinks cannot
 * escape. The service is intentionally stateless; revisions are content
 * hashes supplied by callers, which keeps concurrent agent edits observable.
 * Batched existence checks authorize their root once, then canonicalize all
 * independent candidates in parallel against that same security boundary.
 * Git status is the one best-effort operation: it shares the authorization
 * boundary (authorization failures still reject), while a failure of the
 * injected lookup itself degrades to `null` instead of failing the operation.
 * Rename and trash act on the entry itself rather than what a symlink points
 * at: only its folder is canonicalized and kept inside the root. They refuse
 * the root itself, git metadata and `.kilo/worktrees` with what it holds, so
 * neither can move a workspace, corrupt a repository or pull a worktree out
 * from under its work session. The entry is named as its folder lists it,
 * and Windows names the Win32 APIs would reinterpret (trailing dots or
 * spaces, streams, devices) are refused, so no alias of a protected entry
 * (`.git.`, an 8.3 short name) slips past those checks. `.kilo` itself is deliberately left alone:
 * the person can rename or trash it from the OS file manager anyway, and we
 * don't add guardrails beyond the ones above. A rename's "name taken" check precedes the
 * rename, so a destination created in between is replaced (Node has no
 * no-replace rename); the window is accepted.
 * Binary table files (Parquet) are all-or-nothing under a byte cap
 * and container-magic checked; decoding stays in the renderer so no file
 * contents are parsed in main.
 */
export class FilesService {
	private readonly scanLimit: number;
	private readonly textLimitBytes: number;
	private readonly imageLimitBytes: number;
	private readonly fileSystem: FileSystem;
	private readonly tableLimitBytes: number;
	private readonly resolveScanLimit: number;
	private readonly platform: NodeJS.Platform;
	private readonly pendingScanResults = new Map<string, Promise<ScanResult>>();

	constructor(private readonly options: FilesServiceOptions) {
		this.scanLimit = options.scanLimit ?? DEFAULT_SCAN_LIMIT;
		this.textLimitBytes = options.textLimitBytes ?? DEFAULT_TEXT_LIMIT_BYTES;
		this.imageLimitBytes = options.imageLimitBytes ?? DEFAULT_IMAGE_LIMIT_BYTES;
		this.fileSystem = options.fileSystem ?? fs;
		this.tableLimitBytes = options.tableLimitBytes ?? TABLE_LIMIT_BYTES;
		this.resolveScanLimit = options.resolveScanLimit ?? DEFAULT_RESOLVE_SCAN_LIMIT;
		this.platform = options.platform ?? process.platform;
	}

	/** Every entry the explorer shows: folders (ending in `/`) and files, gitignored ones included. */
	list(workspaceDirectory: string): Promise<ScanResult> {
		return this.scan(workspaceDirectory, {
			ignore: [".git", ".git/**"],
			markDirectories: true,
			onlyFiles: false,
		});
	}

	/**
	 * Files a user would mention: gitignored and nested-worktree paths are skipped
	 * by the walk itself, so dependency trees neither slow it nor use up the cap.
	 */
	listFiles(workspaceDirectory: string): Promise<ScanResult> {
		return this.scan(workspaceDirectory, {
			ignore: PROJECT_WALK_IGNORES,
			gitignore: true,
			onlyFiles: true,
		});
	}

	private async scan(
		workspaceDirectory: string,
		walk: Pick<GlobbyOptions, "gitignore" | "ignore" | "markDirectories" | "onlyFiles">,
	): Promise<ScanResult> {
		const root = await this.authorizedRoot(workspaceDirectory);
		// The walk below suppresses traversal errors, which would turn an
		// unreadable root into a silently empty listing. Read the root once
		// so root-level failures still surface; only descendants are
		// best-effort. `opendir` (not `access`) because Windows `access`
		// ignores ACLs.
		try {
			await (await this.fileSystem.promises.opendir(root)).close();
		} catch (error) {
			throw featureErrorForFilesystem(error, "Workspace directory is not readable.");
		}
		const paths: string[] = [];
		let truncated = false;

		for await (const entry of globbyStream("**/*", {
			...walk,
			cwd: root,
			dot: true,
			followSymbolicLinks: false,
			fs: this.fileSystem,
			// A directory can vanish or be locked mid-walk (temp dirs, AV scans,
			// editors). fast-glob only suppresses ENOENT by default, so a
			// transient EPERM/EACCES from `scandir` would fail the entire
			// listing; skip the offending directory instead.
			suppressErrors: true,
		})) {
			if (paths.length === this.scanLimit) {
				truncated = true;
				break;
			}
			paths.push(String(entry).replaceAll("\\", "/"));
		}

		paths.sort((left, right) => left.localeCompare(right));
		return { paths, truncated };
	}

	async existingPaths(
		workspaceDirectory: string,
		relativePaths: readonly string[],
	): Promise<string[]> {
		const root = await this.authorizedRoot(workspaceDirectory);
		const uniquePaths = [...new Set(relativePaths)];
		const results = await Promise.all(
			uniquePaths.map(async (relativePath) =>
				(await this.isContainedFile(root, relativePath)) ? relativePath : null,
			),
		);
		return results.filter((relativePath): relativePath is string => relativePath !== null);
	}

	/**
	 * Resolves a link written by a model or a user against the workspace root.
	 * An exact root file wins. Otherwise every file with the same basename is
	 * walked (shared across concurrent callers) and kept only when its path ends
	 * with the link on a `/` boundary, so `lib/a.ts` never answers `src/a.ts`.
	 */
	async resolveFileLink(
		workspaceDirectory: string,
		relativePath: string,
	): Promise<FileLinkResolution> {
		const linkPath = normalizeLinkPath(relativePath);
		if (!validRelativePath(linkPath)) {
			throw new KernelError("VALIDATION", "File path must stay within the workspace.");
		}
		const root = await this.authorizedRoot(workspaceDirectory);
		if (await this.isContainedFile(root, linkPath)) {
			return { kind: "exact", paths: [linkPath], truncated: false };
		}

		const basename = linkPath.split("/").at(-1) ?? linkPath;
		const walk = await this.basenameWalk(root, basename);
		const verified = await Promise.all(
			walk.paths
				.filter((candidate) => isSuffixLinkMatch(candidate, linkPath))
				.map(async (candidate) =>
					(await this.isContainedFile(root, candidate)) ? candidate : null,
				),
		);
		const paths = verified
			.filter((candidate): candidate is string => candidate !== null)
			.toSorted(byPathLengthThenName)
			.slice(0, FILE_LINK_MATCH_LIMIT);
		return {
			kind: paths.length > 0 ? "matches" : "none",
			paths,
			truncated: walk.truncated,
		};
	}

	private basenameWalk(root: string, basename: string): Promise<ScanResult> {
		const key = `${root}\0${basename}`;
		const pending = this.pendingScanResults.get(key);
		if (pending) return pending;
		const walk = this.walkBasename(root, basename).finally(() => {
			this.pendingScanResults.delete(key);
		});
		this.pendingScanResults.set(key, walk);
		return walk;
	}

	private async walkBasename(root: string, basename: string): Promise<ScanResult> {
		const paths: string[] = [];
		let truncated = false;
		for await (const entry of globbyStream(`**/${escapeGlobSegment(basename)}`, {
			cwd: root,
			dot: true,
			followSymbolicLinks: false,
			onlyFiles: true,
			gitignore: true,
			ignore: PROJECT_WALK_IGNORES,
			fs: this.fileSystem,
			suppressErrors: true,
		})) {
			if (paths.length === this.resolveScanLimit) {
				truncated = true;
				break;
			}
			paths.push(String(entry).replaceAll("\\", "/"));
		}
		return { paths, truncated };
	}

	private async isContainedFile(root: string, relativePath: string): Promise<boolean> {
		if (!validRelativePath(relativePath)) return false;
		try {
			const target = await realpath(path.resolve(root, ...relativePath.split(/[\\/]+/u)));
			return inside(root, target) && (await stat(target)).isFile();
		} catch {
			return false;
		}
	}

	async read(workspaceDirectory: string, relativePath: string): Promise<FileReadResult> {
		const target = await this.fileTarget(workspaceDirectory, relativePath);
		const metadata = await stat(target);
		const byteLength = metadata.size;
		const extension = path.extname(target).toLowerCase();

		if (DEFERRED_PREVIEW_EXTENSIONS.has(extension)) {
			return { kind: "unsupported", reason: "preview-deferred", byteLength };
		}

		const tableFormat = BINARY_TABLE_TYPES.get(extension);
		if (tableFormat) return this.readTable(target, tableFormat, byteLength);

		const imageType = IMAGE_TYPES.get(extension);
		if (imageType) {
			if (byteLength > this.imageLimitBytes) {
				return { kind: "unsupported", reason: "too-large", byteLength };
			}
			const contents = await this.readBytes(target, byteLength);
			return {
				kind: "image",
				mimeType: imageType,
				base64: contents.toString("base64"),
				byteLength,
			};
		}

		const truncated = byteLength > this.textLimitBytes;
		const contents = await this.readBytes(target, Math.min(byteLength, this.textLimitBytes));
		if (contents.includes(0)) {
			return { kind: "unsupported", reason: "binary", byteLength };
		}

		let text: string;
		try {
			const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
			text = decoder.decode(contents, { stream: truncated });
		} catch {
			return { kind: "unsupported", reason: "binary", byteLength };
		}

		return {
			kind: "text",
			contents: text,
			byteLength,
			truncated,
			...(!truncated ? { revision: sha256(contents) } : {}),
		};
	}

	async gitStatus(workspaceDirectory: string): Promise<FileGitStatusEntry[] | null> {
		const root = await this.authorizedRoot(workspaceDirectory);
		return this.options.gitStatus(root).catch(() => null);
	}

	/** A file or folder inside the workspace, symlinks resolved (what an external editor opens). */
	async resolveEntryPath(workspaceDirectory: string, relativePath: string): Promise<string> {
		if (!validRelativePath(relativePath)) {
			throw new KernelError("VALIDATION", "File path must stay within the workspace.");
		}
		const root = await this.authorizedRoot(workspaceDirectory);
		try {
			const target = await realpath(path.resolve(root, ...relativePath.split(/[\\/]+/u)));
			if (!inside(root, target)) {
				throw new KernelError("VALIDATION", "File path escapes the workspace.");
			}
			return target;
		} catch (error) {
			throw featureErrorForFilesystem(error, "File path is invalid.");
		}
	}

	/**
	 * Renames a file or folder inside its folder. The entry itself is renamed
	 * (a symlink stays a symlink); a name already taken is refused, except
	 * the entry's own under another case on a case-insensitive filesystem.
	 */
	async rename(
		workspaceDirectory: string,
		relativePath: string,
		newName: string,
	): Promise<{ relativePath: string }> {
		if (!validEntryName(newName, this.platform)) {
			throw new KernelError(
				"VALIDATION",
				this.platform === "win32"
					? `"${newName}" isn't a valid name. Names can't end in a dot or space, or contain slashes or <>:"|?*.`
					: "Enter a name without slashes.",
			);
		}
		const { root, target } = await this.entryTarget(workspaceDirectory, relativePath);
		const destination = path.join(path.dirname(target), newName);
		if (isProtectedEntry(root, destination, this.platform)) {
			throw new KernelError("VALIDATION", `An item can't be named "${newName}" here.`);
		}
		try {
			const [source, existing] = await Promise.all([
				lstat(target),
				lstat(destination).catch(() => null),
			]);
			// Only a case-only rename may land on itself: a hard link shares the
			// inode under another name, and some filesystems report inode 0.
			const caseOnly =
				source.ino !== 0 &&
				existing?.ino === source.ino &&
				existing.dev === source.dev &&
				path.basename(target).toLowerCase() === newName.toLowerCase();
			if (existing && !caseOnly) {
				throw new KernelError("VALIDATION", `"${newName}" already exists in this folder.`);
			}
			// Not atomic with the check above: see the class comment.
			await rename(target, destination);
		} catch (error) {
			throw featureErrorForFilesystem(error, "The item could not be renamed.");
		}
		return { relativePath: path.relative(root, destination).split(path.sep).join("/") };
	}

	async trash(workspaceDirectory: string, relativePath: string): Promise<{ trashed: true }> {
		const trash = this.options.trash;
		if (!trash) throw new KernelError("UNAVAILABLE", "Moving files to the trash is unavailable.");
		const { target } = await this.entryTarget(workspaceDirectory, relativePath);
		await trash(target);
		return { trashed: true };
	}

	async write(
		workspaceDirectory: string,
		relativePath: string,
		contents: string,
		expectedRevision: string,
		force = false,
	): Promise<{ status: "saved"; revision: string } | { status: "conflict"; diskRevision: string }> {
		const target = await this.fileTarget(workspaceDirectory, relativePath);
		const nextContents = Buffer.from(contents, "utf8");
		if (nextContents.byteLength > this.textLimitBytes) {
			throw new KernelError("VALIDATION", "File contents exceed the editable size limit.");
		}
		const metadata = await stat(target);
		if (metadata.size > this.textLimitBytes) {
			throw new KernelError("VALIDATION", "File exceeds the editable size limit.");
		}
		const diskContents = await this.readBytes(target, metadata.size);
		const diskRevision = sha256(diskContents);
		if (!force && diskRevision !== expectedRevision) {
			return { status: "conflict", diskRevision };
		}

		await atomicWriteFile(target, nextContents, { mode: metadata.mode & 0o7777 });
		return { status: "saved", revision: sha256(nextContents) };
	}

	private async authorizedRoot(workspaceDirectory: string): Promise<string> {
		if (!path.isAbsolute(workspaceDirectory)) {
			throw new KernelError("VALIDATION", "Workspace directory must be absolute.");
		}
		try {
			const root = await realpath(workspaceDirectory);
			if (!(await stat(root)).isDirectory()) {
				throw new KernelError("VALIDATION", "Workspace directory is not a directory.");
			}
			await this.options.authorize(root);
			return root;
		} catch (error) {
			throw featureErrorForFilesystem(error, "Workspace directory is invalid.");
		}
	}

	/**
	 * An existing file or folder inside the workspace, named without
	 * following it: its folder is resolved and kept inside the root, so a
	 * symlink is itself the target and can't lead an operation outside. The
	 * name is the one its folder lists, so an alias of a protected entry is
	 * judged as that entry or refused.
	 */
	private async entryTarget(
		workspaceDirectory: string,
		relativePath: string,
	): Promise<{ root: string; target: string }> {
		if (!validRelativePath(relativePath)) {
			throw new KernelError("VALIDATION", "File path must stay within the workspace.");
		}
		const segments = relativePath.split(/[\\/]+/u).filter((segment) => segment !== ".");
		if (this.platform === "win32" && segments.some(isAmbiguousWindowsName)) {
			throw new KernelError("VALIDATION", "File path is invalid.");
		}
		const root = await this.authorizedRoot(workspaceDirectory);
		const name = segments.at(-1);
		if (name === undefined) {
			throw new KernelError("VALIDATION", "That item can't be renamed or deleted.");
		}
		try {
			const parent = await realpath(path.resolve(root, ...segments.slice(0, -1)));
			if (parent !== root && !inside(root, parent)) {
				throw new KernelError("VALIDATION", "File path escapes the workspace.");
			}
			if (isProtectedEntry(root, path.join(parent, name), this.platform)) {
				throw new KernelError("VALIDATION", "That item can't be renamed or deleted.");
			}
			await lstat(path.join(parent, name));
			const stored = storedEntryName(await readdir(parent), name);
			if (stored === null) throw new KernelError("NOT_FOUND", "File not found.");
			const target = path.join(parent, stored);
			if (isProtectedEntry(root, target, this.platform)) {
				throw new KernelError("VALIDATION", "That item can't be renamed or deleted.");
			}
			return { root, target };
		} catch (error) {
			throw featureErrorForFilesystem(error, "File path is invalid.");
		}
	}

	private async fileTarget(workspaceDirectory: string, relativePath: string): Promise<string> {
		const target = await this.resolveEntryPath(workspaceDirectory, relativePath);
		try {
			if (!(await stat(target)).isFile()) {
				throw new KernelError("VALIDATION", "File path does not identify a file.");
			}
		} catch (error) {
			throw featureErrorForFilesystem(error, "File path is invalid.");
		}
		return target;
	}

	private async readTable(
		target: string,
		format: BinaryTableFormat,
		byteLength: number,
	): Promise<FileReadResult> {
		if (byteLength > this.tableLimitBytes) {
			return { kind: "unsupported", reason: "too-large", byteLength };
		}
		const contents = await this.readUpTo(target, byteLength + 1, this.tableLimitBytes + 1);
		if (contents.byteLength > this.tableLimitBytes) {
			return { kind: "unsupported", reason: "too-large", byteLength: contents.byteLength };
		}
		if (!hasTableMagic(format, contents)) {
			return { kind: "unsupported", reason: "invalid-table", byteLength: contents.byteLength };
		}
		return {
			kind: "table",
			format,
			base64: contents.toString("base64"),
			byteLength: contents.byteLength,
			revision: sha256(contents),
		};
	}

	/**
	 * Reads to EOF, tolerating short reads, but never more than `maxBytes`.
	 * The buffer starts at the expected size (stat size + 1, so growth is
	 * noticed without a cap-sized allocation for small files) and only grows
	 * toward `maxBytes` if the file grew after `stat`. Callers pass one byte
	 * past their limit so an oversized or growing file is detectable and a
	 * partial (footer-less) payload never passes as complete.
	 */
	private async readUpTo(target: string, initialBytes: number, maxBytes: number): Promise<Buffer> {
		const handle = await open(target, "r");
		try {
			let contents = Buffer.allocUnsafe(Math.min(initialBytes, maxBytes));
			let length = 0;
			while (length < maxBytes) {
				if (length === contents.byteLength) {
					const grown = Buffer.allocUnsafe(Math.min(contents.byteLength * 2, maxBytes));
					contents.copy(grown, 0, 0, length);
					contents = grown;
				}
				const { bytesRead } = await handle.read(
					contents,
					length,
					contents.byteLength - length,
					length,
				);
				if (bytesRead === 0) break;
				length += bytesRead;
			}
			return contents.subarray(0, length);
		} finally {
			await handle.close();
		}
	}

	private async readBytes(target: string, byteLength: number): Promise<Buffer> {
		const handle = await open(target, "r");
		try {
			const contents = Buffer.alloc(byteLength);
			const { bytesRead } = await handle.read(contents, 0, byteLength, 0);
			return contents.subarray(0, bytesRead);
		} finally {
			await handle.close();
		}
	}
}
