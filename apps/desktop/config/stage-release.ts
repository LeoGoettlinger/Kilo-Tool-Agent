import {
	appendFile,
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	readdir,
	realpath,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { fetchReleaseArtifact } from "./fetch-release-artifact.js";
import { getPreviewBuildTime, getPublishAppVersion, getReleaseTrack } from "./release.js";

const targets = [
	["mac", "darwin", "arm64"],
	["windows", "win32", "x64"],
	["windows-arm64", "win32", "arm64"],
	["linux", "linux", "x64"],
	["linux-arm64", "linux", "arm64"],
] as const;
type ReleaseTarget = (typeof targets)[number][0];
type SbomTarget = { target: ReleaseTarget; platform: string };

const makeResults = z
	.array(
		z.object({
			platform: z.string(),
			arch: z.string(),
			packageJSON: z.object({ name: z.string().min(1), version: z.string() }),
			artifacts: z.array(z.string()).min(1),
		}),
	)
	.min(1);

export async function stageRelease(input: {
	artifactRoot: string;
	manifestRoot: string;
	projectRoot: string;
	version: string;
	activeTargets: readonly ReleaseTarget[];
}): Promise<SbomTarget[]> {
	const [artifactRoot, manifestRoot] = await Promise.all([
		realpath(input.artifactRoot),
		realpath(input.manifestRoot),
	]);
	const results: z.infer<typeof makeResults> = [];
	const sbomTargets: SbomTarget[] = [];
	for (const [target, platform, arch] of targets) {
		if (!input.activeTargets.includes(target)) continue;
		const sourceRoot = path.join(artifactRoot, `release-${target}`);
		const manifestDirectory = path.join(manifestRoot, target, "make-results");
		const manifests = (await readdir(manifestDirectory)).filter((entry) =>
			/^[a-f0-9]{64}\.forge-make\.json$/.test(entry),
		);
		const [manifest] = manifests;
		if (!manifest || manifests.length !== 1) {
			throw new Error(`Expected one Forge make manifest for ${target}.`);
		}
		const manifestPath = path.join(manifestDirectory, manifest);
		if (!(await lstat(manifestPath)).isFile() || (await realpath(manifestPath)) !== manifestPath) {
			throw new Error(`Expected a downloaded regular Forge manifest for ${target}.`);
		}
		const entries = makeResults.parse(JSON.parse(await readFile(manifestPath, "utf8")));
		for (const entry of entries) {
			if (
				entry.platform !== platform ||
				entry.arch !== arch ||
				entry.packageJSON.version !== input.version
			) {
				throw new Error(`Wrong platform, architecture or version in Forge results for ${target}.`);
			}
			const artifacts = await Promise.all(
				entry.artifacts.map(async (artifact) => {
					const [out, make, ...parts] = artifact.split("/");
					if (
						out !== "out" ||
						make !== "make" ||
						parts.length === 0 ||
						parts.some(
							(part) =>
								!part || part === "." || part === ".." || /[\\:]/.test(part) || part.includes("\0"),
						)
					) {
						throw new Error(`Invalid Forge artifact path for ${target}.`);
					}
					const source = path.join(sourceRoot, ...parts);
					if (!(await lstat(source)).isFile() || (await realpath(source)) !== source) {
						throw new Error(`Expected a downloaded regular artifact for ${target}.`);
					}
					return path.relative(input.projectRoot, source).split(path.sep).join("/");
				}),
			);
			results.push({ ...entry, artifacts });
		}
		sbomTargets.push({ target, platform: `${platform}-${arch}` });
	}
	const destination = path.join(input.projectRoot, "out", "verified-publish", "make-results");
	await mkdir(destination, { recursive: true });
	await writeFile(path.join(destination, "verified.forge-make.json"), JSON.stringify(results));
	return sbomTargets;
}

async function main() {
	const { RELEASE_ARTIFACTS_DIR, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
	if (!RELEASE_ARTIFACTS_DIR || !GITHUB_REPOSITORY || !GITHUB_TOKEN) {
		throw new Error("Release staging requires the output path and GitHub credentials.");
	}
	const track = getReleaseTrack(process.env);
	const pins = {
		mac: process.env.RELEASE_MAC_PIN,
		windows: process.env.RELEASE_WINDOWS_PIN,
		"windows-arm64": process.env.RELEASE_WINDOWS_ARM64_PIN,
		linux: process.env.RELEASE_LINUX_PIN,
		"linux-arm64": process.env.RELEASE_LINUX_ARM64_PIN,
	};
	const selected = targets.flatMap(([target]) => {
		const pin = pins[target];
		return pin ? [{ target, pin }] : [];
	});
	if (selected.length === 0 || (track === "stable" && selected.length !== targets.length)) {
		throw new Error(`Incomplete verified release candidates for ${track}.`);
	}
	const projectRoot = path.resolve(import.meta.dirname, "..");
	const { version: baseVersion } = z
		.object({ version: z.string() })
		.parse(JSON.parse(await readFile(path.join(projectRoot, "package.json"), "utf8")));
	const version = getPublishAppVersion({
		track,
		version: baseVersion,
		...(process.env.RELEASE_VERSION ? { releaseVersion: process.env.RELEASE_VERSION } : {}),
		now: getPreviewBuildTime(process.env),
	});
	const manifestRoot = await mkdtemp(
		path.join(path.dirname(RELEASE_ARTIFACTS_DIR), "release-stage-"),
	);
	try {
		await mkdir(RELEASE_ARTIFACTS_DIR);
		const credentials = { repository: GITHUB_REPOSITORY, token: GITHUB_TOKEN };
		const downloads = await Promise.allSettled(
			selected.map(async ({ target, pin }) => {
				const destination = path.join(manifestRoot, target);
				await fetchReleaseArtifact(pin, destination, credentials);
				await rename(
					path.join(destination, "make"),
					path.join(RELEASE_ARTIFACTS_DIR, `release-${target}`),
				);
			}),
		);
		const failed = downloads.find((download) => download.status === "rejected");
		if (failed) throw failed.reason;
		const sboms = await stageRelease({
			artifactRoot: RELEASE_ARTIFACTS_DIR,
			manifestRoot,
			projectRoot,
			version,
			activeTargets: selected.map(({ target }) => target),
		});
		if (process.env.GITHUB_OUTPUT) {
			await appendFile(process.env.GITHUB_OUTPUT, `sbom_targets=${JSON.stringify(sboms)}\n`);
		}
	} finally {
		await rm(manifestRoot, { recursive: true, force: true });
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
	await main();
