import { describe, expect, it } from "vitest";

import type { LocalInferenceHardwareProfile } from "@kilo-desktop/plugin-local-inference/contracts";

import catalogJson from "../../test/fixtures/catalog.json";
import { parseRecipeCatalog } from "./recipe-catalog";
import {
	parseRecipeTargetOverride,
	recipeHardwareFor,
	recipeRunsOn,
	recipesForDevice,
	recipeTargetFor,
} from "./recipe-target";

const GIB = 1024 ** 3;
const rtx = (name: string, vramGb: number): LocalInferenceHardwareProfile => ({
	name,
	kind: "dedicated-gpu",
	accelerator: "cuda",
	memoryTotalBytes: vramGb * GIB,
	systemMemoryTotalBytes: 64 * GIB,
	memoryBandwidthGBps: 1000,
});

const recipes = parseRecipeCatalog(catalogJson).models.flatMap((model) => model.recipes);
const runnable = (target: ReturnType<typeof recipeTargetFor>) =>
	target ? recipes.filter((recipe) => recipeRunsOn(recipe, target)).map((recipe) => recipe.id) : [];

describe("which recipes run here", () => {
	it("counts NVIDIA GPUs as recipe hardware", () => {
		expect(recipeHardwareFor("NVIDIA GeForce RTX 5090")).toEqual(["geforce-rtx"]);
		expect(recipeHardwareFor("NVIDIA RTX PRO 6000 Blackwell")).toEqual(["rtx-pro"]);
		expect(recipeHardwareFor("NVIDIA GB10")).toEqual(["rtx-spark", "dgx-spark"]);
		expect(recipeHardwareFor("AMD Radeon RX 7900")).toEqual([]);
	});

	it("keeps native llama.cpp recipes for the OS, hardware and GPU memory", () => {
		expect(runnable(recipeTargetFor(rtx("NVIDIA GeForce RTX 5090", 32), "win32"))).toEqual([
			"google/gemma-4-26b-a4b/geforce-rtx/windows/llama-cpp/24gb/q4-k-m/vision-mtp",
			"google/gemma-4-26b-a4b/geforce-rtx/windows/llama-cpp/26gb/q4-k-m/vision-mtp",
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/24gb/iq4-xs/vision-mtp",
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/30gb/q4-k-m/vision-dflash2",
		]);
		expect(runnable(recipeTargetFor(rtx("NVIDIA GeForce RTX 4090", 24), "win32"))).toEqual([
			"google/gemma-4-26b-a4b/geforce-rtx/windows/llama-cpp/24gb/q4-k-m/vision-mtp",
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/24gb/iq4-xs/vision-mtp",
		]);
	});

	it("runs none on a Mac or without CUDA", () => {
		expect(recipeTargetFor(rtx("NVIDIA GeForce RTX 5090", 32), "darwin")).toBeNull();
		expect(recipeTargetFor({ ...rtx("Apple M4", 32), accelerator: "metal" }, "linux")).toBeNull();
		expect(recipeTargetFor(null, "win32")).toBeNull();
	});

	it("offers one recipe per precision and variant, the one tuned closest to the device", () => {
		const offered = (target: ReturnType<typeof recipeTargetFor>) =>
			recipesForDevice(recipes, target!, new Set()).map((recipe) => recipe.id);

		// Gemma's 24 GB and 26 GB tunings of the same quantization: the larger fits a 32 GB card.
		expect(offered(recipeTargetFor(rtx("NVIDIA GeForce RTX 5090", 32), "win32"))).toEqual([
			"google/gemma-4-26b-a4b/geforce-rtx/windows/llama-cpp/26gb/q4-k-m/vision-mtp",
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/24gb/iq4-xs/vision-mtp",
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/30gb/q4-k-m/vision-dflash2",
		]);
		expect(offered(recipeTargetFor(rtx("NVIDIA GeForce RTX 4090", 24), "win32"))).toEqual([
			"google/gemma-4-26b-a4b/geforce-rtx/windows/llama-cpp/24gb/q4-k-m/vision-mtp",
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/24gb/iq4-xs/vision-mtp",
		]);
		// Unknown memory: the smallest floor.
		expect(offered(parseRecipeTargetOverride("geforce-rtx"))).toContain(
			"google/gemma-4-26b-a4b/geforce-rtx/windows/llama-cpp/24gb/q4-k-m/vision-mtp",
		);
	});

	it("reads a development override as a pretend machine", () => {
		expect(parseRecipeTargetOverride("rtx-spark:128@linux")).toEqual({
			os: new Set(["linux"]),
			hardware: ["rtx-spark"],
			vramGb: 128,
		});
		expect(parseRecipeTargetOverride("geforce-rtx")).toMatchObject({ vramGb: null });
		expect(parseRecipeTargetOverride("")).toBeNull();
		expect(parseRecipeTargetOverride("GeForce RTX")).toBeNull();
	});
});
