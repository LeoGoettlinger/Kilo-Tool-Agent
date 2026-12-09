import { createHash } from "node:crypto";
import {
	appendFile,
	mkdtemp,
	readFile,
	readdir,
	stat,
	writeFile,
	copyFile,
} from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

import { execa } from "execa";
import { z } from "zod";

import {
	classifyReleaseDownload,
	extractReleaseNoteItems,
	findPreviousTrackTag,
	getTrackReleaseName,
	getTrackReleaseTag,
	getTrackReleaseVersionFromTag,
	getGithubReleaseWrite,
	getGithubReleaseFlags,
	getLatestAliasKey,
	groupGeneratedReleaseNotes,
	sanitizeGeneratedReleaseNotes,
	type ReleaseDownload,
} from "./track-release.js";
import {
	readReleaseHighlights,
	RELEASE_HIGHLIGHTS_DIRECTORY,
	withReleaseHighlights,
} from "./release-highlights.js";
import {
	getPreviewBuildTime,
	getArtifactKey,
	getPublishAppVersion,
	getReleaseTrack,
	getReleasePrefix,
	getUpdatePublishUrl,
	type ReleaseTrack,
} from "./release.js";
import type { TrackDownloadManifestEntry, TrackReleaseManifest } from "./release-manifest.js";

export type { TrackReleaseManifest };

const MOVING_CACHE_CONTROL = "public,max-age=60,must-revalidate";
const IMMUTABLE_CACHE_CONTROL = "public,max-age=31536000,immutable";

async function main(): Promise<void> {
	const repository = required("GITHUB_REPOSITORY");
	const token = required("GITHUB_TOKEN");
	const bucket = required("UPDATE_S3_BUCKET");
	const publishUrl = getUpdatePublishUrl(process.env);
	if (!publishUrl) throw new Error("UPDATE_PUBLISH_URL is required to publish track aliases.");
	const track = getReleaseTrack(process.env);
	const packageJson = JSON.parse(
		await readFile(new URL("../package.json", import.meta.url), "utf8"),
	) as { version: string };
	const version = getPublishAppVersion({
		version: packageJson.version,
		track,
		...(process.env.RELEASE_VERSION ? { releaseVersion: process.env.RELEASE_VERSION } : {}),
		now: getPreviewBuildTime(process.env),
	});
	const tag = getTrackReleaseTag(track, version);
	const name = getTrackReleaseName(track, version);
	const releaseFlags = getGithubReleaseFlags(track, version);
	const artifactsRoot = path.resolve(process.env.RELEASE_ARTIFACTS_DIR ?? "release-artifacts");
	const artifactFiles = await listFiles(artifactsRoot);
	if (artifactFiles.length === 0)
		throw new Error(`No release artifacts found under ${artifactsRoot}.`);
	const publishedPlatforms = z
		.array(z.object({ platform: z.string().regex(/^(darwin|win32|linux)-(x64|arm64)$/) }))
		.min(1)
		.parse(JSON.parse(required("PUBLISHED_SBOM_TARGETS")))
		.map(({ platform }) => platform);

	const highlightsRead = readReleaseHighlights(RELEASE_HIGHLIGHTS_DIRECTORY, version);
	const previousTag = await findPreviousPublishedTrackTag(repository, token, track, tag);
	const generated = await githubJson<{ body: string }>(
		repository,
		token,
		"/releases/generate-notes",
		{
			method: "POST",
			body: {
				tag_name: tag,
				target_commitish: required("GITHUB_SHA"),
				...(previousTag ? { previous_tag_name: previousTag } : {}),
			},
		},
	);
	const highlights = await highlightsRead;
	console.log(
		highlights === null
			? `Release highlights: none (no release-highlights/${version}.md).`
			: `Release highlights: release-highlights/${version}.md.`,
	);
	const bodyMarkdown = withReleaseHighlights(
		sanitizeGeneratedReleaseNotes(groupGeneratedReleaseNotes(generated.body)),
		highlights,
	);
	const publishedAt = new Date().toISOString();
	const releaseNotes = {
		schemaVersion: 1 as const,
		track,
		version,
		previousVersion: previousTag ? getTrackReleaseVersionFromTag(track, previousTag) : null,
		title: name,
		publishedAt,
		bodyMarkdown,
		items: extractReleaseNoteItems(bodyMarkdown),
	};

	// Assets only ever land on a draft. The workflow publishes the draft after the
	// last asset (binaries, SBOMs) and the update feeds are in place, because
	// GitHub immutable releases freeze a published release's tag and assets.
	const [draftRelease, stagedAssets] = await Promise.all([
		upsertDraftGithubRelease(repository, token, {
			tag,
			name,
			body: bodyMarkdown,
			sha: required("GITHUB_SHA"),
			prerelease: releaseFlags.prerelease,
		}),
		stageGithubAssets(artifactFiles),
	]);
	await execa(
		"gh",
		["release", "upload", tag, ...stagedAssets, "--clobber", "--repo", repository],
		{
			env: { ...process.env, GH_TOKEN: token },
			stdout: "inherit",
			stderr: "inherit",
		},
	);

	const workingDirectory = await mkdtemp(path.join(tmpdir(), "kilo-track-release-"));
	const notesFile = path.join(workingDirectory, `${version}.json`);
	await writeFile(notesFile, `${JSON.stringify(releaseNotes, null, 2)}\n`);

	await publishTrackObjects({
		artifactFiles,
		bucket,
		track,
		notesFile,
		publishedAt,
		publishUrl,
		version,
		workingDirectory,
	});
	if (draftRelease.existed) {
		await reconcileReleaseSboms(repository, token, draftRelease.id, version, publishedPlatforms);
	}
	await writeReleaseOutputs(
		{ tag, releaseId: draftRelease.id, makeLatest: releaseFlags.makeLatest },
		process.env,
	);
}

/**
 * Exposes the tag, draft release id, and latest flag as job outputs so the
 * jobs that attach SBOMs and publish the draft take them from this trusted job
 * instead of from artifacts an untrusted job could have written.
 */
export async function writeReleaseOutputs(
	outputs: { readonly tag: string; readonly releaseId: number; readonly makeLatest: boolean },
	environment: { readonly GITHUB_OUTPUT?: string },
): Promise<void> {
	if (!environment.GITHUB_OUTPUT) return;
	await appendFile(
		environment.GITHUB_OUTPUT,
		`tag=${outputs.tag}\nrelease_id=${outputs.releaseId}\nmake_latest=${outputs.makeLatest}\n`,
	);
}

async function findPreviousPublishedTrackTag(
	repository: string,
	token: string,
	track: ReleaseTrack,
	currentTag: string,
): Promise<string | undefined> {
	const tags: string[] = [];
	const releaseListSchema = z.array(z.object({ tag_name: z.string(), draft: z.boolean() }));
	for (let page = 1; page <= 10; page += 1) {
		const releases = releaseListSchema.parse(
			await githubJson(repository, token, `/releases?per_page=100&page=${page}`),
		);
		// A draft has no tag ref yet, so it cannot be a base for generated notes.
		tags.push(...releases.filter((release) => !release.draft).map((release) => release.tag_name));
		const match = findPreviousTrackTag(tags, track, currentTag);
		if (match) return match;
		if (releases.length < 100) return undefined;
	}
	return undefined;
}

const releaseStateSchema = z.object({ id: z.number().int().positive(), draft: z.boolean() });
const releaseListEntrySchema = releaseStateSchema.extend({ tag_name: z.string() });

async function findGithubReleaseByTag(
	repository: string,
	token: string,
	tag: string,
): Promise<z.infer<typeof releaseStateSchema> | null> {
	const published = releaseStateSchema.nullable().parse(
		await githubJson(repository, token, `/releases/tags/${encodeURIComponent(tag)}`, {
			allowNotFound: true,
		}),
	);
	if (published) return published;

	// GET /releases/tags/{tag} returns 404 for drafts because a draft has no
	// published tag ref yet; fall back to the release list, where drafts appear first.
	const releaseListSchema = z.array(releaseListEntrySchema);
	for (let page = 1; page <= 10; page += 1) {
		const releases = releaseListSchema.parse(
			// Pages are read in order until the draft is found or a short page ends the listing.
			// react-doctor-disable-next-line react-doctor/async-await-in-loop
			await githubJson(repository, token, `/releases?per_page=100&page=${page}`),
		);
		const match = releases.find((release) => release.tag_name === tag);
		if (match) return match;
		if (releases.length < 100) return null;
	}
	return null;
}

/**
 * Creates the release as a draft, or edits the draft a retry found. Nothing is
 * written to a release that already published: immutable releases freeze its tag
 * and assets, so new, replaced, and removed assets all have to happen earlier.
 */
export async function upsertDraftGithubRelease(
	repository: string,
	token: string,
	input: {
		tag: string;
		name: string;
		body: string;
		sha: string;
		prerelease: boolean;
	},
): Promise<{ readonly id: number; readonly existed: boolean }> {
	const existing = await findGithubReleaseByTag(repository, token, input.tag);
	if (existing && !existing.draft) {
		throw new Error(
			`Release ${input.tag} is already published, and immutable releases cannot accept new, replaced, or removed assets. Publish a new version instead of retrying this one.`,
		);
	}
	const body = {
		tag_name: input.tag,
		target_commitish: input.sha,
		name: input.name,
		body: input.body,
		draft: true,
		prerelease: input.prerelease,
	};
	const write = getGithubReleaseWrite(existing?.id ?? null);
	const saved = releaseStateSchema.parse(
		await githubJson(repository, token, write.endpoint, {
			method: write.method,
			body,
		}),
	);
	return { id: saved.id, existed: existing !== null };
}

const releaseAssetsSchema = z.array(
	z.object({ id: z.number().int().positive(), name: z.string() }),
);

export async function reconcileReleaseSboms(
	repository: string,
	token: string,
	releaseId: number,
	version: string,
	publishedPlatforms: readonly string[],
): Promise<void> {
	const { draft } = z
		.object({ draft: z.boolean() })
		.parse(await githubJson(repository, token, `/releases/${releaseId}`));
	if (!draft) {
		throw new Error(
			`Release ${releaseId} is already published, and immutable releases cannot drop assets. Reconciling SBOMs has to happen before publication.`,
		);
	}
	const prefix = `kilo-desktop_${version}_`;
	const managedSbom = /^((?:darwin|win32|linux)-(?:x64|arm64))\.sbom\.(?:cyclonedx|spdx)\.json$/;
	const staleIds: number[] = [];
	const published = new Set(publishedPlatforms);
	for (let page = 1; ; page += 1) {
		const assets = releaseAssetsSchema.parse(
			// Pages are read in order until a short page ends the listing.
			// react-doctor-disable-next-line react-doctor/async-await-in-loop
			await githubJson(
				repository,
				token,
				`/releases/${releaseId}/assets?per_page=100&page=${page}`,
			),
		);
		for (const asset of assets) {
			if (!asset.name.startsWith(prefix)) continue;
			const platform = managedSbom.exec(asset.name.slice(prefix.length))?.[1];
			if (platform && !published.has(platform)) staleIds.push(asset.id);
		}
		if (assets.length < 100) break;
	}
	// Do not shift pages by deleting assets while listing them.
	for (const id of staleIds) {
		// One DELETE at a time stays inside GitHub's secondary rate limits.
		// react-doctor-disable-next-line react-doctor/async-await-in-loop
		await githubRequest(repository, token, `/releases/assets/${id}`, {
			method: "DELETE",
			allowNotFound: true,
		});
	}
}

interface TrackObjectPublicationInput {
	readonly artifactFiles: string[];
	readonly bucket: string;
	readonly track: ReleaseTrack;
	readonly notesFile: string;
	readonly publishedAt: string;
	readonly publishUrl: string;
	readonly version: string;
	readonly workingDirectory: string;
}

type S3ObjectCopier = (
	source: string,
	bucket: string,
	key: string,
	cacheControl: string,
	contentTypeValue: string,
) => Promise<void>;

export async function publishTrackObjects(
	input: TrackObjectPublicationInput,
	copyObject: S3ObjectCopier = s3Copy,
): Promise<TrackReleaseManifest> {
	const releasePrefix = getReleasePrefix(input.track);
	const notesPrefix = `${releasePrefix}/release-notes`;
	await copyObject(
		input.notesFile,
		input.bucket,
		`${notesPrefix}/${input.version}.json`,
		IMMUTABLE_CACHE_CONTROL,
		"application/json",
	);

	const downloads: TrackDownloadManifestEntry[] = [];
	const additionalDownloads: TrackDownloadManifestEntry[] = [];
	for (const file of input.artifactFiles) {
		const download = classifyReleaseDownload(file);
		if (!download) continue;
		const aliasKey = getLatestAliasKey(input.track, download);
		// One upload at a time keeps the manifest in artifact order and S3 load bounded.
		// react-doctor-disable-next-line react-doctor/async-await-in-loop
		await copyObject(
			file,
			input.bucket,
			aliasKey,
			MOVING_CACHE_CONTROL,
			contentType(download.type),
		);
		const fileStat = await stat(file);
		const entry: TrackDownloadManifestEntry = {
			platform: download.platform,
			arch: download.arch,
			type: download.type,
			fileName: path.basename(aliasKey),
			url: publicUrl(
				input.publishUrl,
				getArtifactKey({
					track: input.track,
					platform: publishedArtifactPlatform(download.platform),
					arch: download.arch,
					fileName: download.fileName,
				}),
			),
			size: fileStat.size,
			sha256: createHash("sha256")
				.update(await readFile(file))
				.digest("hex"),
		};
		// Clients released before RPM support reject the whole manifest when
		// `downloads` has a type they don't know; they ignore `additionalDownloads`.
		(entry.type === "rpm" ? additionalDownloads : downloads).push(entry);
	}
	if (downloads.length + additionalDownloads.length === 0)
		throw new Error("No user-downloadable release artifacts were found.");

	await copyObject(
		input.notesFile,
		input.bucket,
		`${notesPrefix}/latest.json`,
		MOVING_CACHE_CONTROL,
		"application/json",
	);
	const manifest: TrackReleaseManifest = {
		schemaVersion: 1,
		track: input.track,
		version: input.version,
		publishedAt: input.publishedAt,
		releaseNotesUrl: publicUrl(input.publishUrl, `${notesPrefix}/${input.version}.json`),
		downloads,
		additionalDownloads,
	};
	const manifestFile = path.join(input.workingDirectory, "latest.json");
	await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
	await copyObject(
		manifestFile,
		input.bucket,
		`${releasePrefix}/latest.json`,
		MOVING_CACHE_CONTROL,
		"application/json",
	);
	return manifest;
}

function publishedArtifactPlatform(
	platform: ReleaseDownload["platform"],
): "darwin" | "linux" | "win32" {
	switch (platform) {
		case "linux":
			return "linux";
		case "macos":
			return "darwin";
		case "windows":
			return "win32";
	}
}

type GithubRequestOptions = { method?: string; body?: unknown; allowNotFound?: boolean };

async function githubRequest(
	repository: string,
	token: string,
	endpoint: string,
	options: GithubRequestOptions = {},
): Promise<Response> {
	const response = await fetch(`https://api.github.com/repos/${repository}${endpoint}`, {
		method: options.method ?? "GET",
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${token}`,
			"X-GitHub-Api-Version": "2022-11-28",
			...(options.body ? { "Content-Type": "application/json" } : {}),
		},
		...(options.body ? { body: JSON.stringify(options.body) } : {}),
	});
	if (!response.ok && !(options.allowNotFound && response.status === 404)) {
		throw new Error(`GitHub API ${endpoint} failed with HTTP ${response.status}.`);
	}
	return response;
}

async function githubJson<T = unknown>(
	repository: string,
	token: string,
	endpoint: string,
	options: GithubRequestOptions = {},
): Promise<T> {
	const response = await githubRequest(repository, token, endpoint, options);
	if (response.status === 404) return null as T;
	return (await response.json()) as T;
}

async function stageGithubAssets(files: string[]): Promise<string[]> {
	const directory = await mkdtemp(path.join(tmpdir(), "kilo-github-release-"));
	const used = new Set<string>();
	const staged: string[] = [];
	for (const file of files) {
		const base = path.basename(file);
		let name = base;
		if (used.has(name)) {
			const download = classifyReleaseDownload(file);
			const prefix = download ? `${download.platform}-${download.arch}` : uniquePathPrefix(file);
			name = `${prefix}-${base}`;
		}
		let suffix = 2;
		while (used.has(name)) {
			name = `${suffix}-${base}`;
			suffix += 1;
		}
		used.add(name);
		const destination = path.join(directory, name);
		await copyFile(file, destination);
		staged.push(destination);
	}
	return staged;
}

function uniquePathPrefix(filePath: string): string {
	return createHash("sha256").update(filePath).digest("hex").slice(0, 8);
}

async function listFiles(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { withFileTypes: true });
	const files = await Promise.all(
		entries.map((entry) => {
			const entryPath = path.join(directory, entry.name);
			return entry.isDirectory() ? listFiles(entryPath) : Promise.resolve([entryPath]);
		}),
	);
	return files.flat().sort();
}

async function s3Copy(
	source: string,
	bucket: string,
	key: string,
	cacheControl: string,
	contentTypeValue: string,
): Promise<void> {
	await execa(
		"aws",
		[
			"s3",
			"cp",
			source,
			`s3://${bucket}/${key}`,
			"--cache-control",
			cacheControl,
			"--content-type",
			contentTypeValue,
			"--only-show-errors",
		],
		{ stdout: "inherit", stderr: "inherit" },
	);
}

function publicUrl(baseUrl: string, key: string): string {
	return `${baseUrl.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

function contentType(type: string): string {
	return (
		{
			deb: "application/vnd.debian.binary-package",
			dmg: "application/x-apple-diskimage",
			rpm: "application/x-rpm",
			setup: "application/vnd.microsoft.portable-executable",
			zip: "application/zip",
		}[type] ?? "application/octet-stream"
	);
}

function required(name: string): string {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`${name} is required.`);
	return value;
}

const entryPoint = process.argv[1];
if (entryPoint && pathToFileURL(path.resolve(entryPoint)).href === import.meta.url) await main();
