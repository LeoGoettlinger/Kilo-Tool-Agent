import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
	publishTrackObjects,
	reconcileReleaseSboms,
	upsertDraftGithubRelease,
	writeReleaseOutputs,
} from "./publish-track-release.js";

/** The `latest.json` schema in clients released before RPM support. */
const preRpmManifestSchema = z.object({
	schemaVersion: z.literal(1),
	track: z.enum(["preview", "stable"]),
	version: z.string(),
	publishedAt: z.string().min(1),
	releaseNotesUrl: z.string().min(1),
	downloads: z.array(
		z.object({
			platform: z.enum(["linux", "macos", "windows"]),
			arch: z.string().min(1),
			type: z.enum(["deb", "dmg", "setup", "zip"]),
			fileName: z.string().min(1),
			url: z.string().min(1),
			size: z.number().int().nonnegative(),
			sha256: z.string().min(1),
		}),
	),
});

describe("track object publication", () => {
	it("publishes immutable notes, stable aliases, the note pointer, then the manifest", async () => {
		const workingDirectory = await mkdtemp(path.join(tmpdir(), "track-publication-test-"));
		const artifactDirectory = path.join(workingDirectory, "make", "deb", "linux", "x64");
		await mkdir(artifactDirectory, { recursive: true });
		const artifact = path.join(artifactDirectory, "kilo-desktop_1.2.3_amd64.deb");
		const notesFile = path.join(workingDirectory, "1.2.3.json");
		await writeFile(artifact, "artifact");
		await writeFile(notesFile, '{"schemaVersion":1}\n');
		const copies: Array<{
			source: string;
			key: string;
			cacheControl: string;
			contentType: string;
		}> = [];
		const copy = vi.fn(
			async (
				source: string,
				_bucket: string,
				key: string,
				cacheControl: string,
				contentType: string,
			) => {
				copies.push({ source, key, cacheControl, contentType });
			},
		);

		const manifest = await publishTrackObjects(
			{
				artifactFiles: [artifact, path.join(workingDirectory, "RELEASES.json")],
				bucket: "desktop-releases",
				track: "stable",
				notesFile,
				publishedAt: "2026-08-26T12:00:00.000Z",
				publishUrl: "https://downloads.example.test/",
				version: "1.2.3",
				workingDirectory,
			},
			copy,
		);

		expect(copies.map(({ key }) => key)).toEqual([
			"kilo-desktop/latest/release-notes/1.2.3.json",
			"kilo-desktop/latest/latest/linux/x64/kilo-desktop.deb",
			"kilo-desktop/latest/release-notes/latest.json",
			"kilo-desktop/latest/latest.json",
		]);
		expect(copies[0]).toMatchObject({
			cacheControl: "public,max-age=31536000,immutable",
			contentType: "application/json",
		});
		expect(copies.slice(1).every(({ cacheControl }) => cacheControl.includes("max-age=60"))).toBe(
			true,
		);
		expect(manifest).toMatchObject({
			schemaVersion: 1,
			track: "stable",
			version: "1.2.3",
			releaseNotesUrl:
				"https://downloads.example.test/kilo-desktop/latest/release-notes/1.2.3.json",
			downloads: [
				{
					arch: "x64",
					fileName: "kilo-desktop.deb",
					platform: "linux",
					sha256: "c7c5c1d70c5dec4416ab6158afd0b223ef40c29b1dc1f97ed9428b94d4cadb1c",
					size: 8,
					type: "deb",
					url: "https://downloads.example.test/kilo-desktop/latest/linux/x64/kilo-desktop_1.2.3_amd64.deb",
				},
			],
		});
		const writtenManifest = JSON.parse(await readFile(copies.at(-1)!.source, "utf8"));
		expect(writtenManifest).toEqual(manifest);
	});

	it("lists an rpm where clients that predate RPM support ignore it", async () => {
		const workingDirectory = await mkdtemp(path.join(tmpdir(), "track-publication-test-"));
		const rpmDirectory = path.join(workingDirectory, "make", "rpm", "x64");
		const debDirectory = path.join(workingDirectory, "make", "deb", "x64");
		await mkdir(rpmDirectory, { recursive: true });
		await mkdir(debDirectory, { recursive: true });
		const artifact = path.join(rpmDirectory, "kilo-desktop-1.2.3-1.x86_64.rpm");
		const deb = path.join(debDirectory, "kilo-desktop_1.2.3_amd64.deb");
		const notesFile = path.join(workingDirectory, "1.2.3.json");
		await writeFile(artifact, "artifact");
		await writeFile(deb, "artifact");
		await writeFile(notesFile, "{}\n");
		const copy = vi.fn(async () => {});

		const manifest = await publishTrackObjects(
			{
				artifactFiles: [artifact, deb],
				bucket: "desktop-releases",
				track: "stable",
				notesFile,
				publishedAt: "2026-08-26T12:00:00.000Z",
				publishUrl: "https://downloads.example.test",
				version: "1.2.3",
				workingDirectory,
			},
			copy,
		);

		expect(copy).toHaveBeenCalledWith(
			artifact,
			"desktop-releases",
			"kilo-desktop/latest/latest/linux/x64/kilo-desktop.rpm",
			"public,max-age=60,must-revalidate",
			"application/x-rpm",
		);
		expect(manifest.downloads).toEqual([expect.objectContaining({ type: "deb" })]);
		expect(manifest.additionalDownloads).toEqual([
			expect.objectContaining({
				platform: "linux",
				arch: "x64",
				type: "rpm",
				fileName: "kilo-desktop.rpm",
				url: "https://downloads.example.test/kilo-desktop/latest/linux/x64/kilo-desktop-1.2.3-1.x86_64.rpm",
			}),
		]);
		expect(preRpmManifestSchema.safeParse(manifest).success).toBe(true);
	});

	it("publishes a release that has only additional downloads", async () => {
		const workingDirectory = await mkdtemp(path.join(tmpdir(), "track-publication-test-"));
		const artifact = path.join(workingDirectory, "rpm", "x64", "kilo-desktop-1.2.3-1.x86_64.rpm");
		await mkdir(path.dirname(artifact), { recursive: true });
		await writeFile(artifact, "artifact");
		const notesFile = path.join(workingDirectory, "1.2.3.json");
		await writeFile(notesFile, "{}\n");

		const manifest = await publishTrackObjects(
			{
				artifactFiles: [artifact],
				bucket: "desktop-releases",
				track: "stable",
				notesFile,
				publishedAt: "2026-08-26T12:00:00.000Z",
				publishUrl: "https://downloads.example.test",
				version: "1.2.3",
				workingDirectory,
			},
			vi.fn(async () => {}),
		);

		expect(manifest.downloads).toEqual([]);
		expect(manifest.additionalDownloads).toHaveLength(1);
	});

	it("refuses to advance pointers when no downloadable artifact exists", async () => {
		const workingDirectory = await mkdtemp(path.join(tmpdir(), "track-publication-test-"));
		const notesFile = path.join(workingDirectory, "1.2.3.json");
		await writeFile(notesFile, "{}\n");
		const copy = vi.fn(async () => {});

		await expect(
			publishTrackObjects(
				{
					artifactFiles: [path.join(workingDirectory, "RELEASES.json")],
					bucket: "desktop-releases",
					track: "preview",
					notesFile,
					publishedAt: "2026-08-26T12:00:00.000Z",
					publishUrl: "https://downloads.example.test",
					version: "1.2.3",
					workingDirectory,
				},
				copy,
			),
		).rejects.toThrow("No user-downloadable release artifacts");
		expect(copy).toHaveBeenCalledOnce();
	});
});

it("removes only stale managed SBOMs after a narrower release, without any new scan results", async () => {
	const version = "1.2.3-preview-261202-12000";
	const firstPage = [
		{ id: 1, name: `kilo-desktop_${version}_win32-arm64.sbom.spdx.json` },
		{ id: 2, name: `kilo-desktop_${version}_win32-x64.sbom.cyclonedx.json` },
		{ id: 3, name: "kilo-desktop_1.2.2_linux-x64.sbom.spdx.json" },
		{ id: 4, name: `kilo-desktop_${version}_linux-x64.sbom.txt` },
		...Array.from({ length: 96 }, (_, i) => ({ id: 1000 + i, name: `other-asset-${i}` })),
	];
	const secondPage = [{ id: 5, name: `kilo-desktop_${version}_linux-arm64.sbom.spdx.json` }];
	const calls: string[] = [];
	vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
		const { pathname, search } = new URL(url);
		calls.push(`${options.method} ${pathname}${search}`);
		if (options.method === "DELETE") {
			return new Response(null, { status: pathname.endsWith("/5") ? 404 : 204 });
		}
		if (pathname === "/repos/fixture/desktop/releases/23") {
			return Response.json({ id: 23, draft: true });
		}
		return Response.json(search.endsWith("page=1") ? firstPage : secondPage);
	});
	try {
		await reconcileReleaseSboms("fixture/desktop", "synthetic-token", 23, version, ["win32-arm64"]);
	} finally {
		vi.unstubAllGlobals();
	}
	expect(calls).toEqual([
		"GET /repos/fixture/desktop/releases/23",
		"GET /repos/fixture/desktop/releases/23/assets?per_page=100&page=1",
		"GET /repos/fixture/desktop/releases/23/assets?per_page=100&page=2",
		"DELETE /repos/fixture/desktop/releases/assets/2",
		"DELETE /repos/fixture/desktop/releases/assets/5",
	]);
});

it("refuses to drop SBOMs from a release that already published", async () => {
	const calls: string[] = [];
	vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
		const { pathname, search } = new URL(url);
		calls.push(`${options.method} ${pathname}${search}`);
		return Response.json({ id: 23, draft: false });
	});
	try {
		await expect(
			reconcileReleaseSboms("fixture/desktop", "synthetic-token", 23, "1.2.3", ["win32-arm64"]),
		).rejects.toThrow("already published");
	} finally {
		vi.unstubAllGlobals();
	}
	expect(calls).toEqual(["GET /repos/fixture/desktop/releases/23"]);
});

describe("draft release upsert", () => {
	function recordGithubCalls(options: {
		byTag?: { id: number; draft: boolean } | null;
		pages?: Array<Array<{ id: number; tag_name: string; draft: boolean }>>;
		savedId?: number;
	}) {
		const calls: Array<{ method: string; path: string; body?: unknown }> = [];
		const fetchStub = async (url: string, init: RequestInit = {}) => {
			const { pathname, search } = new URL(url);
			const method = init.method ?? "GET";
			calls.push({
				method,
				path: `${pathname}${search}`,
				...(init.body ? { body: JSON.parse(String(init.body)) } : {}),
			});
			if (method === "GET" && pathname.includes("/releases/tags/")) {
				return options.byTag
					? Response.json(options.byTag)
					: new Response("not found", { status: 404 });
			}
			if (method === "GET" && pathname.endsWith("/releases")) {
				const page = Number(new URLSearchParams(search).get("page") ?? "1");
				return Response.json(options.pages?.[page - 1] ?? []);
			}
			return Response.json({ id: options.savedId ?? 41, draft: true });
		};
		return { calls, fetch: fetchStub };
	}

	const draft = {
		tag: "v1.2.3",
		name: "Kilo Desktop v1.2.3",
		body: "notes",
		sha: "abc123",
		prerelease: false,
	};

	it("creates the release as a draft and returns its id", async () => {
		const { calls, fetch } = recordGithubCalls({ byTag: null, pages: [[]], savedId: 99 });
		vi.stubGlobal("fetch", fetch);
		try {
			await expect(
				upsertDraftGithubRelease("fixture/desktop", "synthetic-token", draft),
			).resolves.toEqual({ id: 99, existed: false });
		} finally {
			vi.unstubAllGlobals();
		}
		expect(calls).toEqual([
			{ method: "GET", path: "/repos/fixture/desktop/releases/tags/v1.2.3" },
			{ method: "GET", path: "/repos/fixture/desktop/releases?per_page=100&page=1" },
			{
				method: "POST",
				path: "/repos/fixture/desktop/releases",
				body: {
					tag_name: "v1.2.3",
					target_commitish: "abc123",
					name: "Kilo Desktop v1.2.3",
					body: "notes",
					draft: true,
					prerelease: false,
				},
			},
		]);
	});

	it("finds an existing draft from the releases list when /releases/tags returns 404", async () => {
		const firstPage = Array.from({ length: 100 }, (_, i) => ({
			id: 1000 + i,
			tag_name: `v0.0.${i}`,
			draft: false,
		}));
		const secondPage = [{ id: 41, tag_name: "v1.2.3", draft: true }];
		const { calls, fetch } = recordGithubCalls({
			byTag: null,
			pages: [firstPage, secondPage],
			savedId: 41,
		});
		vi.stubGlobal("fetch", fetch);
		try {
			await expect(
				upsertDraftGithubRelease("fixture/desktop", "synthetic-token", draft),
			).resolves.toEqual({ id: 41, existed: true });
		} finally {
			vi.unstubAllGlobals();
		}
		expect(calls.map(({ method, path: callPath }) => `${method} ${callPath}`)).toEqual([
			"GET /repos/fixture/desktop/releases/tags/v1.2.3",
			"GET /repos/fixture/desktop/releases?per_page=100&page=1",
			"GET /repos/fixture/desktop/releases?per_page=100&page=2",
			"PATCH /repos/fixture/desktop/releases/41",
		]);
		expect(calls[3]?.body).toMatchObject({ draft: true });
	});

	it("refuses to write assets to a release that already published", async () => {
		const { calls, fetch } = recordGithubCalls({ byTag: { id: 41, draft: false } });
		vi.stubGlobal("fetch", fetch);
		try {
			await expect(
				upsertDraftGithubRelease("fixture/desktop", "synthetic-token", draft),
			).rejects.toThrow("already published");
		} finally {
			vi.unstubAllGlobals();
		}
		expect(calls).toEqual([{ method: "GET", path: "/repos/fixture/desktop/releases/tags/v1.2.3" }]);
	});
});

describe("release outputs", () => {
	it("appends the draft tag, release id, and latest flag to the GitHub Actions step output file", async () => {
		const directory = await mkdtemp(path.join(tmpdir(), "release-tag-output-test-"));
		const outputFile = path.join(directory, "output");
		await writeFile(outputFile, "existing=value\n");

		await writeReleaseOutputs(
			{ tag: "v1.2.3-preview-261104-11000", releaseId: 470665978, makeLatest: false },
			{ GITHUB_OUTPUT: outputFile },
		);

		expect(await readFile(outputFile, "utf8")).toBe(
			"existing=value\ntag=v1.2.3-preview-261104-11000\nrelease_id=470665978\nmake_latest=false\n",
		);
	});

	it("does nothing outside GitHub Actions", async () => {
		await expect(
			writeReleaseOutputs({ tag: "v1.2.3", releaseId: 41, makeLatest: true }, {}),
		).resolves.toBeUndefined();
	});
});
