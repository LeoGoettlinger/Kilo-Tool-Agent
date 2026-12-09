import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { it, expect, onTestFinished } from "vitest";

import { stageRelease } from "./stage-release.js";

const lanes = [
	["mac", "darwin", "arm64", "release.zip"],
	["windows", "win32", "x64", "RELEASES"],
	["windows-arm64", "win32", "arm64", "RELEASES"],
	["linux", "linux", "x64", "release.deb"],
	["linux-arm64", "linux", "arm64", "release.deb"],
] as const;

async function releaseFixture(
	change?: "missing-lane" | "escape" | "wrong-version" | "missing-file",
) {
	const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), "stable-release-test-")));
	onTestFinished(() => rm(directory, { recursive: true, force: true }));
	const input = {
		artifactRoot: path.join(directory, "release-artifacts"),
		manifestRoot: path.join(directory, "forge-make-artifacts"),
		activeTargets: lanes.map(([target]) => target),
		projectRoot: path.join(directory, "apps", "desktop"),
		version: "1.2.3",
	};
	await mkdir(input.projectRoot, { recursive: true });
	const sources: string[] = [];
	for (const [target, platform, arch, filename] of lanes) {
		const last = target === "linux-arm64";
		if (last && change === "missing-lane") continue;
		const source = path.join(input.artifactRoot, `release-${target}`, filename);
		await mkdir(path.dirname(source), { recursive: true });
		if (!last || change !== "missing-file") await writeFile(source, target);
		sources.push(source);
		const manifestDirectory = path.join(input.manifestRoot, target, "make-results");
		await mkdir(manifestDirectory, { recursive: true });
		await writeFile(
			path.join(manifestDirectory, `${"a".repeat(64)}.forge-make.json`),
			JSON.stringify([
				{
					platform,
					arch,
					packageJSON: {
						name: "fixture",
						version: last && change === "wrong-version" ? "9.9.9" : input.version,
					},
					artifacts: [
						last && change === "escape" ? "out/make/../../outside.zip" : `out/make/${filename}`,
					],
				},
			]),
		);
	}
	const output = path.join(
		input.projectRoot,
		"out/verified-publish/make-results/verified.forge-make.json",
	);
	return { input, output, sources };
}

it("rewrites all five platform results to the exact downloaded package files", async () => {
	const { input, output, sources } = await releaseFixture();
	const sboms = await stageRelease(input);
	const results = JSON.parse(await readFile(output, "utf8"));
	expect(
		results.map((result: { platform: string; arch: string }) => [result.platform, result.arch]),
	).toEqual(lanes.map(([, platform, arch]) => [platform, arch]));
	const files = results.flatMap((result: { artifacts: string[] }) =>
		result.artifacts.map((artifact) => path.resolve(input.projectRoot, artifact)),
	);
	expect(files).toEqual(sources);
	expect(sboms).toEqual(
		lanes.map(([target, platform, arch]) => ({ target, platform: `${platform}-${arch}` })),
	);
});

it.each([
	[["windows-arm64"], ["win32-arm64"]],
	[
		["mac", "linux-arm64"],
		["darwin-arm64", "linux-arm64"],
	],
] as const)("limits Preview publication and SBOMs to %j", async (targets, platforms) => {
	const { input, output } = await releaseFixture();
	const sboms = await stageRelease({ ...input, activeTargets: targets });
	const results = JSON.parse(await readFile(output, "utf8"));
	expect(
		results.map(
			(result: { platform: string; arch: string }) => `${result.platform}-${result.arch}`,
		),
	).toEqual(platforms);
	expect(sboms).toEqual(targets.map((target, i) => ({ target, platform: platforms[i] })));
});

it.each([
	["missing-lane", /linux-arm64/],
	["escape", /Invalid Forge artifact path for linux-arm64/],
	["wrong-version", /version in Forge results for linux-arm64/],
	["missing-file", /release-linux-arm64/],
] as const)("prevents publication for %s", async (change, error) => {
	const { input, output } = await releaseFixture(change);
	await expect(stageRelease(input)).rejects.toThrow(error);
	await expect(readFile(output)).rejects.toMatchObject({ code: "ENOENT" });
});
