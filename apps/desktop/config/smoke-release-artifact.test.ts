import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
	assertWindowsAuthenticodeSignature,
	findReleaseUpdateArtifact,
	seedDataCollectionOptOut,
	smokeReleaseArtifact,
	spawnReleaseCandidate,
	windowsAuthenticodeCheck,
	windowsProcessTreeKill,
} from "./smoke-release-artifact.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
	await Promise.all(
		temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })),
	);
});

async function temporaryMakeDirectory(): Promise<string> {
	const directory = await mkdtemp(path.join(os.tmpdir(), "kilo-release-smoke-"));
	temporaryDirectories.push(directory);
	return directory;
}

it("launches the candidate without the runner's OIDC request credentials", async () => {
	const script = `
		const assert = require("node:assert/strict");
		const names = Object.keys(process.env).map((key) => key.toUpperCase());
		assert.ok(!names.includes("ACTIONS_ID_TOKEN_REQUEST_URL"));
		assert.ok(!names.includes("ACTIONS_ID_TOKEN_REQUEST_TOKEN"));
		assert.ok(!names.includes("GITHUB_PATH"));
		assert.equal(process.env.KILO_RELEASE_SMOKE_READY_FILE, "fixture-ready");
	`;
	const child = spawnReleaseCandidate(process.execPath, ["-e", script], "fixture-ready", {
		...process.env,
		ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example.invalid",
		actions_id_token_request_token: "synthetic-oidc-value",
		GITHUB_PATH: "fixture-runner-path-file",
	});
	await expect(once(child, "exit")).resolves.toEqual([0, null]);
});

describe("release update artifact selection", () => {
	it("selects the macOS ZIP consumed by Squirrel.Mac", async () => {
		const makeDirectory = await temporaryMakeDirectory();
		const artifact = path.join(makeDirectory, "zip", "darwin", "arm64", "Kilo Preview.zip");
		await mkdir(path.dirname(artifact), { recursive: true });
		await writeFile(artifact, "zip");

		await expect(findReleaseUpdateArtifact(makeDirectory, "darwin")).resolves.toBe(artifact);
	});

	it("selects the full Windows NuGet package consumed by Squirrel", async () => {
		const makeDirectory = await temporaryMakeDirectory();
		const artifact = path.join(makeDirectory, "squirrel.windows", "x64", "Kilo-1.2.3-full.nupkg");
		await mkdir(path.dirname(artifact), { recursive: true });
		await Promise.all([
			writeFile(artifact, "full"),
			writeFile(path.join(path.dirname(artifact), "Kilo-1.2.3-delta.nupkg"), "delta"),
		]);

		await expect(findReleaseUpdateArtifact(makeDirectory, "win32")).resolves.toBe(artifact);
	});

	it("rejects a release without exactly one platform update payload", async () => {
		const makeDirectory = await temporaryMakeDirectory();

		await expect(findReleaseUpdateArtifact(makeDirectory, "darwin")).rejects.toThrow(
			"Expected exactly one macOS update ZIP",
		);
	});
});

describe("release smoke platforms", () => {
	it.each(["linux", "freebsd"] as const)("refuses to smoke-test %s artifacts", async (platform) => {
		await expect(smokeReleaseArtifact(platform)).rejects.toThrow(
			`Release artifact smoke testing is unsupported on ${platform}.`,
		);
	});
});

describe("release smoke profile", () => {
	it("opts the fresh profile out of data collection so the smoke launch sends no telemetry", async () => {
		const userDataDirectory = path.join(await temporaryMakeDirectory(), "user-data");

		await seedDataCollectionOptOut(userDataDirectory);

		const preferences = JSON.parse(
			await readFile(path.join(userDataDirectory, "preferences.json"), "utf8"),
		);
		expect(preferences).toEqual({ allowDataCollection: false });
	});
});

describe("Windows smoke app termination", () => {
	it("force-kills the whole process tree so helpers and sidecars release payload files", () => {
		expect(windowsProcessTreeKill(4242)).toEqual({
			file: "taskkill",
			args: ["/PID", "4242", "/T", "/F"],
		});
	});
});

describe("Windows Authenticode smoke check", () => {
	it("verifies signatures with PowerShell 7 instead of Windows PowerShell 5.1", () => {
		const check = windowsAuthenticodeCheck("C:\\Kilo Preview.exe");

		expect(check.file).toBe("pwsh");
		expect(check.env.KILO_RELEASE_SMOKE_EXECUTABLE).toBe("C:\\Kilo Preview.exe");
		expect(check.env.PSModulePath).toBeUndefined();
	});

	it("accepts a signature trusted by Windows", () => {
		expect(() =>
			assertWindowsAuthenticodeSignature({
				Status: "Valid",
				StatusMessage: "Signature verified.",
				SignerThumbprint: "0123456789ABCDEF",
			}),
		).not.toThrow();
	});

	it("accepts an intact signature from the configured internal PKI", () => {
		expect(() =>
			assertWindowsAuthenticodeSignature({
				Status: "UnknownError",
				StatusMessage:
					"A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider.",
				SignerThumbprint: "0123456789ABCDEF",
			}),
		).not.toThrow();
	});

	it.each([
		{ Status: "NotSigned", StatusMessage: "The file is not digitally signed." },
		{ Status: "HashMismatch", StatusMessage: "The contents have been altered." },
		{
			Status: "UnknownError",
			StatusMessage:
				"A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider.",
			SignerThumbprint: null,
		},
		{
			Status: "UnknownError",
			StatusMessage: "The revocation function was unable to check revocation.",
			SignerThumbprint: "0123456789ABCDEF",
		},
	])("rejects $Status: $StatusMessage", (signature) => {
		expect(() => assertWindowsAuthenticodeSignature(signature)).toThrow(
			`Invalid release executable signature: ${signature.Status}`,
		);
	});
});
