/** Pinned release used for the staged notebook runtime executables. */
export const NTERACT_RELEASE = {
	tag: "v2.11.0-stable.202611261702",
	version: "2.11.0-stable.202611261702",
	channel: "stable",
	commit: "66ed4ce9bcad632a047e159b65866c8d4b79e476",
	repository: "https://github.com/nteract/nteract.git",
} as const;

/** Published, platform-independent notebook frontend from the pinned release. */
export const NTERACT_NOTEBOOK_UI = {
	assetName: "nteract-stable-notebook-ui.tar.gz",
	bytes: 11_374_977,
	sha256: "66470bb504b848a0fcb373d902724d0c3d5d57042ba8600103d362c339e07f28",
} as const satisfies ReleaseAsset;

export interface NativeReleaseArtifact {
	readonly target: string;
	readonly platform: NodeJS.Platform;
	readonly arch: NodeJS.Architecture;
	readonly assetName: string;
	readonly executable: string;
	readonly bytes: number;
	readonly sha256: string;
}

export type RuntimedArtifact = NativeReleaseArtifact;

export interface ReleaseAsset {
	readonly assetName: string;
	readonly bytes: number;
	readonly sha256: string;
}

/**
 * `runtimed` singleton daemon. These are standalone, Python-free executables
 * published by the same nteract release as the embedded notebook UI.
 */
export const RUNTIMED_ARTIFACTS = [
	{
		target: "darwin-arm64",
		platform: "darwin",
		arch: "arm64",
		assetName: "runtimed-darwin-arm64",
		executable: "runtimed",
		bytes: 48_604_720,
		sha256: "2361069147e1714d944f3675b323dcac4eb8022320bdb9042571870cdbbf9cf9",
	},
	{
		target: "darwin-x64",
		platform: "darwin",
		arch: "x64",
		assetName: "runtimed-darwin-x64",
		executable: "runtimed",
		bytes: 50_594_352,
		sha256: "c4393015ec84616d70594a31d482114b4701957528d98c2180caff8bb4875774",
	},
	{
		target: "linux-x64",
		platform: "linux",
		arch: "x64",
		assetName: "runtimed-linux-x64",
		executable: "runtimed",
		bytes: 54_260_072,
		sha256: "7cfdb2a28de1ca999afcebbbdc36685aecfe032bd7ce3d93509c8a9c26cd1599",
	},
	{
		target: "linux-arm64",
		platform: "linux",
		arch: "arm64",
		assetName: "runtimed-linux-arm64",
		executable: "runtimed",
		bytes: 56_689_592,
		sha256: "00e6e70d725a1c9a943410933976d18aeedbbd2b0c660067e4e9cea513f59ab0",
	},
	{
		target: "win32-arm64",
		platform: "win32",
		arch: "arm64",
		assetName: "runtimed-windows-arm64.exe",
		executable: "runtimed.exe",
		bytes: 46_170_976,
		sha256: "8b7e19e8e8fec87ecee6c07b7ceacccf2bd2381c3643c60734061c696d152fd7",
	},
	{
		target: "win32-x64",
		platform: "win32",
		arch: "x64",
		assetName: "runtimed-windows-x64.exe",
		executable: "runtimed.exe",
		bytes: 49_738_080,
		sha256: "51eee4e00e807e15261786d4fa324097dcbb7a79277c12e5a7874a8d9ddf4fef",
	},
] as const satisfies readonly NativeReleaseArtifact[];

export function nteractDownloadUrl(assetName: string): string {
	return `https://github.com/nteract/nteract/releases/download/${NTERACT_RELEASE.tag}/${assetName}`;
}

export function findRuntimedArtifact(
	platform: NodeJS.Platform = process.platform,
	arch: NodeJS.Architecture = process.arch,
): NativeReleaseArtifact | undefined {
	return RUNTIMED_ARTIFACTS.find(
		(candidate) => candidate.platform === platform && candidate.arch === arch,
	);
}

export function getRuntimedArtifact(
	platform: NodeJS.Platform = process.platform,
	arch: NodeJS.Architecture = process.arch,
): NativeReleaseArtifact {
	const artifact = findRuntimedArtifact(platform, arch);
	if (!artifact) {
		throw new Error(`runtimed is not configured for ${platform}/${arch}`);
	}
	return artifact;
}

export function runtimedDownloadUrl(artifact: NativeReleaseArtifact): string {
	return nteractDownloadUrl(artifact.assetName);
}
