import type { LocalInferenceHardwareProfile } from "@kilo-desktop/plugin-local-inference/contracts";

import type { Recipe } from "./recipe-catalog";

const GIBIBYTE = 1024 ** 3;

/** Which recipes run on this machine: its OS and the recipe hardware ids it counts as. */
export interface RecipeTarget {
	readonly os: ReadonlySet<string>;
	/** Recipe hardware ids, most specific first (a GB10 is an RTX Spark before a DGX Spark). */
	readonly hardware: readonly string[];
	/** GPU memory recipes' `min_vidmem_gb` is checked against; null skips the check. */
	readonly vramGb: number | null;
}

/**
 * A pretend machine for development (`KILO_NVIDIA_MODELS_HARDWARE`):
 * `<recipe hardware id>[:<GPU memory in GB>][@<windows|linux>]`, e.g.
 * `geforce-rtx:32` or `rtx-spark:128@linux`. Null when unset or malformed.
 */
export function parseRecipeTargetOverride(value: string | undefined): RecipeTarget | null {
	const match = /^([a-z][a-z0-9-]*)(?::(\d+(?:\.\d+)?))?(?:@(windows|linux))?$/.exec(
		value?.trim() ?? "",
	);
	if (!match) return null;
	const [, hardware, vram, os] = match;
	return {
		os: new Set([os ?? "windows"]),
		hardware: [hardware!],
		vramGb: vram === undefined ? null : Number.parseFloat(vram),
	};
}

/** The recipe OS of a Node platform; null where NVIDIA publishes no llama.cpp recipes (macOS). */
export function recipeOs(platform: NodeJS.Platform): string | null {
	if (platform === "win32") return "windows";
	if (platform === "linux") return "linux";
	return null;
}

/** The recipe hardware ids an NVIDIA GPU name counts as, most specific first. */
export function recipeHardwareFor(gpuName: string): string[] {
	if (/\bGB10\b|RTX\s*Spark|DGX\s*Spark/i.test(gpuName)) return ["rtx-spark", "dgx-spark"];
	if (/DGX\s*Station|GB300/i.test(gpuName)) return ["dgx-station"];
	if (/RTX\s*PRO|RTX\s*A\d{3,4}|Quadro|RTX\s*\d{4}\s*Ada/i.test(gpuName)) return ["rtx-pro"];
	if (/GeForce|RTX/i.test(gpuName)) return ["geforce-rtx"];
	return [];
}

/** The machine as recipes see it: an NVIDIA (CUDA) GPU on Windows or Linux; null elsewhere. */
export function recipeTargetFor(
	profile: LocalInferenceHardwareProfile | null,
	platform: NodeJS.Platform,
): RecipeTarget | null {
	const os = recipeOs(platform);
	if (!os || !profile || profile.accelerator !== "cuda") return null;
	const hardware = recipeHardwareFor(profile.name);
	if (hardware.length === 0) return null;
	return {
		os: new Set([os]),
		hardware,
		vramGb: profile.memoryTotalBytes > 0 ? profile.memoryTotalBytes / GIBIBYTE : null,
	};
}

/** A native llama.cpp recipe for this OS and hardware whose memory floor this GPU meets. */
export function recipeRunsOn(recipe: Recipe, target: RecipeTarget): boolean {
	if (recipe.backend !== "llama-cpp" || recipe.platform.execution !== "native") return false;
	if (!target.os.has(recipe.platform.os)) return false;
	if (!target.hardware.includes(recipe.hardware)) return false;
	const floor = recipe.min_vidmem_gb;
	return floor == null || target.vramGb === null || floor <= target.vramGb + 0.5;
}

/**
 * The recipes to offer for one model on this machine: one per precision and
 * variant (what a person chooses between), picking the recipe tuned closest
 * to it — the most specific hardware, then the largest memory floor the GPU
 * meets (it uses more of the card), then NVIDIA's recommended one. Without
 * a known GPU memory size the smallest floor is the safe pick.
 */
export function recipesForDevice(
	recipes: readonly Recipe[],
	target: RecipeTarget,
	recommended: ReadonlySet<string>,
): Recipe[] {
	const floor = (recipe: Recipe) => recipe.min_vidmem_gb ?? 0;
	const better = (a: Recipe, b: Recipe) => {
		const rank = target.hardware.indexOf(a.hardware) - target.hardware.indexOf(b.hardware);
		if (rank !== 0) return rank < 0;
		if (floor(a) !== floor(b))
			return target.vramGb === null ? floor(a) < floor(b) : floor(a) > floor(b);
		return recommended.has(a.id) && !recommended.has(b.id);
	};
	const chosen = new Map<string, Recipe>();
	for (const recipe of recipes) {
		if (!recipeRunsOn(recipe, target)) continue;
		const key = `${recipe.precision}\u0000${recipe.variant ?? ""}`;
		const current = chosen.get(key);
		if (!current || better(recipe, current)) chosen.set(key, recipe);
	}
	return [...chosen.values()];
}
