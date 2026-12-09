import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

export function parseReleaseArtifactPin(pin: string): { id: string; digest: string } {
	const match = /^(\d+):(?:sha256:)?([a-f0-9]{64})$/.exec(pin);
	if (!match?.[1] || !match[2]) throw new Error("Expected a release artifact ID and SHA-256.");
	return { id: match[1], digest: match[2] };
}

function assertDigest(id: string, expected: string, actual: string): void {
	if (actual !== expected) {
		throw new Error(`SHA-256 mismatch for release artifact ${id}.`);
	}
}

async function soleArchive(directory: string): Promise<string> {
	const entries = await readdir(directory, { withFileTypes: true });
	const files = entries.filter((entry) => entry.isFile());
	if (files.length !== 1) {
		throw new Error(
			`Expected exactly one downloaded release artifact archive; found ${files.length}.`,
		);
	}
	return path.join(directory, files[0]!.name);
}

async function extractArchive(archive: string, destination: string): Promise<void> {
	const env = { ...process.env };
	delete env.GITHUB_TOKEN;
	if (process.platform === "win32") {
		await run(
			"pwsh",
			[
				"-NoProfile",
				"-NonInteractive",
				"-Command",
				"Expand-Archive -LiteralPath $env:RELEASE_ZIP -DestinationPath $env:RELEASE_OUT",
			],
			{ env: { ...env, RELEASE_ZIP: archive, RELEASE_OUT: destination } },
		);
	} else {
		await run("unzip", ["-q", archive, "-d", destination], { env });
	}
}

/**
 * Verifies an archive downloaded by `actions/download-artifact` against the
 * publishing job's pin, then extracts it. The GitHub-hosted smoke runners
 * cannot reach the REST download endpoint (HTTP 403), so they fetch the
 * archive through the Actions artifact service instead.
 */
export async function installReleaseArtifact(
	pin: string,
	downloadDirectory: string,
	destination: string,
): Promise<void> {
	const { id, digest } = parseReleaseArtifactPin(pin);
	const archive = await soleArchive(downloadDirectory);
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(archive)) hash.update(chunk);
	assertDigest(id, digest, hash.digest("hex"));
	await extractArchive(archive, destination);
}

export async function fetchReleaseArtifact(
	pin: string,
	destination: string,
	{ repository, token }: { repository: string; token: string },
	request = fetch,
): Promise<void> {
	const { id, digest: expectedDigest } = parseReleaseArtifactPin(pin);
	if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !token) {
		throw new Error("Downloading a release artifact requires a GitHub repository and token.");
	}
	const response = await request(
		`https://api.github.com/repos/${repository}/actions/artifacts/${id}/zip`,
		{
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2022-11-28",
			},
			redirect: "manual",
			signal: AbortSignal.timeout(30_000),
		},
	);
	const location = URL.parse(response.headers.get("location") ?? "");
	if (
		response.status !== 302 ||
		location?.protocol !== "https:" ||
		location.username ||
		location.password
	) {
		throw new Error(
			`GitHub did not provide a download for release artifact ${id} (HTTP ${response.status}).`,
		);
	}
	const directory = await mkdtemp(path.join(os.tmpdir(), "release-artifact-"));
	try {
		const archive = path.join(directory, "artifact.zip");
		const download = await request(location, {
			headers: { "Accept-Encoding": "identity" },
			redirect: "error",
			signal: AbortSignal.timeout(10 * 60_000),
		});
		if (download.status !== 200 || !download.body) {
			throw new Error(`Release artifact ${id} download failed (HTTP ${download.status}).`);
		}
		const hash = createHash("sha256");
		await pipeline(
			download.body,
			new Transform({
				transform(chunk, _encoding, callback) {
					hash.update(chunk);
					callback(null, chunk);
				},
			}),
			createWriteStream(archive, { flags: "wx", mode: 0o600 }),
		);
		assertDigest(id, expectedDigest, hash.digest("hex"));
		await extractArchive(archive, destination);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}
