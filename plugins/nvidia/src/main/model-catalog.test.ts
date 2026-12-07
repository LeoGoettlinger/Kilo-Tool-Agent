import { describe, expect, it, vi } from "vitest";

import catalogJson from "../test/fixtures/catalog.json";
import { COMMIT, fakeNetwork, sizeOf } from "../test/fake-hugging-face";
import { HfClient } from "./hf/HfClient";
import { createNvidiaModelCatalog, UNSUPPORTED_MACHINE } from "./model-catalog";
import { RecipeStore } from "./recipes/RecipeStore";
import type { RecipeTarget } from "./recipes/recipe-target";

const GEFORCE_32GB: RecipeTarget = {
	os: new Set(["windows"]),
	hardware: ["geforce-rtx"],
	vramGb: 32,
};

function catalog(target: RecipeTarget | null, network = fakeNetwork()) {
	const logger = { warn: vi.fn() };
	const recipes = new RecipeStore({
		fetch: network.fetch,
		cacheDir: `/nonexistent/${crypto.randomUUID()}`,
		logger,
		baseUrl: "https://recipes.test/recipes/",
	});
	const source = createNvidiaModelCatalog({
		recipes,
		hf: new HfClient({ fetch: network.fetch }),
		target: async () => target,
		logger,
	});
	return { source, network, logger };
}

describe("the NVIDIA model catalog", () => {
	it("lists the recipes that run here, pinned to their Hugging Face commits", async () => {
		const { source, network } = catalog(GEFORCE_32GB);

		const { models, total } = await source.list();

		expect(total).toBe(2);
		expect(models.map((model) => model.id)).toEqual(["qwen/qwen3.8-27b", "google/gemma-4-26b-a4b"]);
		const [qwen, gemma] = models;
		expect(qwen).toMatchObject({
			name: "Qwen3.8-27B",
			publisher: "qwen",
			numParameters: 27_000_000_000,
			tags: ["nvidia-recipe", "recommended"],
			capabilities: { vision: true, chat: true },
		});
		expect(gemma).toMatchObject({ numParameters: 26_000_000_000, activeParameters: 4_000_000_000 });
		const dflash = qwen!.quantizations.find((entry) => entry.id.endsWith("vision-dflash2"))!;
		expect(dflash).toEqual({
			id: "qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/30gb/q4-k-m/vision-dflash2",
			method: "Q4_K_M · vision-dflash2",
			fileName: "Qwen3.8-27B-UD-Q4_K_M.gguf",
			sizeBytes: sizeOf("Qwen3.8-27B-UD-Q4_K_M.gguf"),
			sha256: network.sha256("unsloth/Qwen3.8-27B-GGUF", "Qwen3.8-27B-UD-Q4_K_M.gguf"),
			files: [
				expect.objectContaining({ role: "draft", name: "Qwen3.8-27B-DFlash2-Q4_K_M.gguf" }),
				expect.objectContaining({ role: "mmproj", name: "mmproj-F16.gguf" }),
			],
		});

		const identity = { modelId: qwen!.id, quantizationId: dflash.id };
		const signal = new AbortController().signal;
		await expect(source.downloadUrl(identity, signal)).resolves.toBe(
			`https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/${COMMIT}/Qwen3.8-27B-UD-Q4_K_M.gguf`,
		);
		await expect(source.downloadUrl(identity, signal, dflash.files![1])).resolves.toBe(
			// The recipe pins its projector to a commit already.
			"https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/4ca720788d1e01f1bff70c033e0d0028fd02e502/mmproj-F16.gguf",
		);
	});

	it("downloads a split model's remaining shards with it", async () => {
		const { source } = catalog({
			os: new Set(["windows"]),
			hardware: ["rtx-pro"],
			vramGb: 96,
		});

		const { models } = await source.list();

		expect(models[0]!.quantizations[0]).toMatchObject({
			fileName: "NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-Q4_K_M-00001-of-00002.gguf",
			files: expect.arrayContaining([
				expect.objectContaining({
					role: "shard",
					name: "NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-Q4_K_M-00002-of-00002.gguf",
				}),
			]),
		});
	});

	it("skips a recipe whose files Hugging Face doesn't have", async () => {
		const { source, logger } = catalog(
			GEFORCE_32GB,
			fakeNetwork({ missing: ["incoai/Qwen3.8-27B-DFlash2-GGUF"] }),
		);

		const { models } = await source.list();

		expect(models[0]!.quantizations.map((entry) => entry.id)).not.toContain(
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/30gb/q4-k-m/vision-dflash2",
		);
		expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("vision-dflash2"));
	});

	it("estimates a model's size from its files when its name doesn't say", async () => {
		const network = fakeNetwork();
		const renamed = structuredClone(catalogJson);
		renamed.models = renamed.models.map((entry) =>
			entry.id === "qwen/qwen3.8-27b" ? { ...entry, display_name: "Qwen/Qwen3.8-Flash" } : entry,
		);
		const fetch = async (input: string | URL | Request) =>
			String(input).endsWith("/recipes/catalog.json")
				? new Response(JSON.stringify(renamed))
				: network.fetch(input);
		const { source } = catalog(GEFORCE_32GB, { ...network, fetch });

		const { models } = await source.list();

		const flash = models.find((entry) => entry.name === "Qwen3.8-Flash")!;
		expect(flash.numParameters).toBe(Math.round(sizeOf("Qwen3.8-27B-UD-IQ4_XS.gguf") / 0.55));
	});

	it("says why it has nothing on a machine no recipe runs on", async () => {
		const { source } = catalog(null);

		await expect(source.list()).rejects.toThrow(UNSUPPORTED_MACHINE);
		expect(source.access()).toMatchObject({ status: "signed-in" });
	});

	it("refuses a download it has not listed", async () => {
		const { source } = catalog(GEFORCE_32GB);

		await expect(
			source.downloadUrl({ modelId: "x", quantizationId: "y" }, new AbortController().signal),
		).rejects.toThrow("no longer available");
	});
});
