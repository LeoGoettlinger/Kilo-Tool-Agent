import type { KernelLogger } from "@kilo-desktop/kernel";
import type {
	ModelCatalog,
	ModelCatalogEntry,
	ModelCatalogFile,
	ModelCatalogQuantization,
	ModelCatalogSource,
} from "@kilo-desktop/plugin-local-inference/contracts";

import type { HfClient, HfFileInfo } from "./hf/HfClient";
import { hfFileName, hfResolveUrl, remainingShards, type HfFileRef } from "./hf/hf-url";
import { inspectRecipe } from "./recipes/launch-recipe";
import type { Recipe, RecipeCatalog, RecipeModel } from "./recipes/recipe-catalog";
import { RECIPES_REVISION, type RecipeStore } from "./recipes/RecipeStore";
import { recipesForDevice, type RecipeTarget } from "./recipes/recipe-target";

export const UNSUPPORTED_MACHINE =
	"NVIDIA's model recipes need an NVIDIA RTX GPU on Windows or Linux.";

const GGUF_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$/;

interface ResolvedFiles {
	readonly main: HfFileInfo;
	readonly extra: ReadonlyMap<
		string,
		{ readonly info: HfFileInfo; readonly file: ModelCatalogFile }
	>;
}

export interface NvidiaModelCatalogOptions {
	readonly recipes: Pick<RecipeStore, "load" | "subscribe">;
	readonly hf: Pick<HfClient, "fileInfo">;
	/** The machine as recipes see it; null when no recipe runs here. */
	readonly target: () => Promise<RecipeTarget | null>;
	readonly logger: Pick<KernelLogger, "warn">;
}

/** The Hugging Face files a llama.cpp recipe runs: its model, draft and vision projector. */
export function recipeFileRefs(recipe: Recipe): {
	main: HfFileRef | null;
	draft: HfFileRef | null;
	mmproj: HfFileRef | null;
} {
	return inspectRecipe(recipe).files;
}

function parameterCounts(name: string): { total: number; active?: number } {
	const total = /(\d+(?:\.\d+)?)B(?![a-z])/i.exec(name.replace(/-A\d+(?:\.\d+)?B/i, ""));
	const active = /-A(\d+(?:\.\d+)?)B/i.exec(name);
	return {
		total: total ? Math.round(Number.parseFloat(total[1]!) * 1e9) : 0,
		...(active ? { active: Math.round(Number.parseFloat(active[1]!) * 1e9) } : {}),
	};
}

const BYTES_PER_PARAMETER = 0.55;

/** The model's own weights: the main file and its shards, not the draft or projector. */
function mainWeightBytes(quantization: ModelCatalogQuantization): number {
	return (quantization.files ?? [])
		.filter((file) => file.role === "shard")
		.reduce((total, file) => total + file.sizeBytes, quantization.sizeBytes);
}

/** "IQ4_XS · vision-mtp": recipes are already the ones for this device, so no hardware or memory. */
function quantizationMethod(recipe: Recipe): string {
	const precision = recipe.precision.toUpperCase().replaceAll("-", "_");
	return recipe.variant ? `${precision} · ${recipe.variant}` : precision;
}

/**
 * NVIDIA's local inference recipes as a `kilo.local-inference/model-catalog`:
 * one model per recipe model with a llama.cpp recipe that runs on this
 * machine, one quantization per precision and variant, using the recipe
 * tuned closest to this machine (`recipesForDevice`; its id is the recipe id). Each
 * quantization's files (the model and its shards, the draft, the projector)
 * are pinned to their Hugging Face commit with their size and SHA-256 when
 * the catalog is listed, and downloads come from exactly those commits. The
 * catalog is public: no account, always readable.
 */
export function createNvidiaModelCatalog(options: NvidiaModelCatalogOptions): ModelCatalogSource {
	const resolved = new Map<string, ResolvedFiles>();

	const resolveFiles = async (recipe: Recipe): Promise<ResolvedFiles | null> => {
		const refs = recipeFileRefs(recipe);
		if (!refs.main) return null;
		const main = await options.hf.fileInfo(refs.main);
		const extras: [HfFileRef, ModelCatalogFile["role"]][] = [
			...remainingShards(main.ref).map((ref): [HfFileRef, ModelCatalogFile["role"]] => [
				ref,
				"shard",
			]),
			...(refs.draft ? [[refs.draft, "draft"] as [HfFileRef, ModelCatalogFile["role"]]] : []),
			...(refs.mmproj ? [[refs.mmproj, "mmproj"] as [HfFileRef, ModelCatalogFile["role"]]] : []),
		];
		const infos = await Promise.all(extras.map(([ref]) => options.hf.fileInfo(ref)));
		const extra = new Map<string, { info: HfFileInfo; file: ModelCatalogFile }>();
		for (const [index, info] of infos.entries()) {
			const name = hfFileName(info.ref);
			if (!GGUF_NAME.test(name) || extra.has(name) || name === hfFileName(main.ref)) continue;
			extra.set(name, {
				info,
				file: { role: extras[index]![1], name, sizeBytes: info.sizeBytes, sha256: info.sha256 },
			});
		}
		return GGUF_NAME.test(hfFileName(main.ref)) ? { main, extra } : null;
	};

	const quantizationFor = async (
		recipe: Recipe,
		method: string,
	): Promise<ModelCatalogQuantization | null> => {
		try {
			const files = await resolveFiles(recipe);
			if (!files) return null;
			resolved.set(recipe.id, files);
			const extra = [...files.extra.values()].map((entry) => entry.file);
			return {
				id: recipe.id,
				method,
				sizeBytes: files.main.sizeBytes,
				sha256: files.main.sha256,
				fileName: hfFileName(files.main.ref),
				...(extra.length > 0 ? { files: extra } : {}),
			};
		} catch (error) {
			options.logger.warn(
				`Skipping NVIDIA recipe ${recipe.id}: ${error instanceof Error ? error.message : String(error)}`,
			);
			return null;
		}
	};

	const entryFor = async (
		model: RecipeModel,
		recipes: readonly Recipe[],
		catalog: RecipeCatalog,
	): Promise<ModelCatalogEntry | null> => {
		const ordered = recipes.toSorted(
			(a, b) => Number(catalog.recommended.has(b.id)) - Number(catalog.recommended.has(a.id)),
		);
		const quantizations = (
			await Promise.all(
				ordered.map((recipe) => quantizationFor(recipe, quantizationMethod(recipe))),
			)
		).filter((entry): entry is ModelCatalogQuantization => entry !== null);
		if (quantizations.length === 0) return null;
		const name = model.displayName.slice(model.displayName.indexOf("/") + 1);
		const counts = parameterCounts(name);
		// A name without a size ("Flash-Next"): about two parameters per byte of a ~4-bit file.
		const total =
			counts.total ||
			Math.round(
				Math.min(...quantizations.map((entry) => mainWeightBytes(entry))) / BYTES_PER_PARAMETER,
			);
		const contextWindowSize = Math.max(
			0,
			...recipes.map((recipe) => inspectRecipe(recipe).contextLength ?? 0),
		);
		const vision = model.modalities.includes("image");
		const recommended = recipes.some((recipe) => catalog.recommended.has(recipe.id));
		const experimental = recipes.every((recipe) => recipe.status === "experimental");
		return {
			id: model.id,
			name,
			description: model.summary,
			numParameters: total,
			...(counts.active === undefined ? {} : { activeParameters: counts.active }),
			modelType: vision ? "Vision language model" : "Text generation",
			publisher: model.builder,
			libraryName: "llama.cpp",
			license: "See the model card",
			contextWindowSize,
			tags: [
				"nvidia-recipe",
				...(recommended ? ["recommended"] : []),
				...(experimental ? ["experimental"] : []),
			],
			quantizations,
			capabilities: { chat: true, embedding: false, vision, toolCalling: false },
		};
	};

	return {
		access: () => ({ status: "signed-in", accountKey: `recipes:${RECIPES_REVISION}` }),
		subscribe: (onChange) => options.recipes.subscribe(onChange),
		async list(): Promise<ModelCatalog> {
			const [catalog, target] = await Promise.all([options.recipes.load(), options.target()]);
			if (!target) throw new Error(UNSUPPORTED_MACHINE);
			const entries = await Promise.all(
				catalog.models.map((model) => {
					const recipes = recipesForDevice(model.recipes, target, catalog.recommended);
					return recipes.length > 0 ? entryFor(model, recipes, catalog) : null;
				}),
			);
			const models = entries
				.filter((entry): entry is ModelCatalogEntry => entry !== null)
				.toSorted(
					(a, b) =>
						Number(b.tags.includes("recommended")) - Number(a.tags.includes("recommended")) ||
						a.name.localeCompare(b.name),
				);
			return { models, total: models.length };
		},
		async downloadUrl(identity, _signal, file) {
			const files = resolved.get(identity.quantizationId);
			if (!files) throw new Error("This NVIDIA recipe is no longer available.");
			if (!file) return hfResolveUrl(files.main.ref);
			const extra = files.extra.get(file.name);
			if (!extra) throw new Error(`This NVIDIA recipe has no file named ${file.name}.`);
			return hfResolveUrl(extra.info.ref);
		},
	};
}
