import { z } from "zod";

/**
 * The parts of NVIDIA's local inference recipe catalog (`catalog.json`,
 * schema version 1) kilo.nvidia reads. Unknown fields are ignored so a newer
 * catalog keeps parsing; a recipe that doesn't fit this shape is skipped,
 * not the whole catalog.
 */
const recipeSchema = z.object({
	id: z.string().min(1),
	hardware: z.string().min(1),
	platform: z.object({ os: z.string(), execution: z.string() }),
	backend: z.string(),
	backend_version: z.string().nullable().optional(),
	backend_min_version: z.string().nullable().optional(),
	min_vidmem_gb: z.number().nullable().optional(),
	precision: z.string().min(1),
	variant: z.string().nullable().optional(),
	status: z.string().optional(),
	checkpoint: z.object({
		target: z.string().min(1),
		draft: z.string().nullable().optional(),
	}),
	serve: z.object({ command: z.string().min(1) }),
	sampling: z.string().nullable().optional(),
	notes: z.string().nullable().optional(),
});
export type Recipe = z.infer<typeof recipeSchema>;

const modelSchema = z.object({
	id: z.string().min(1),
	display_name: z.string().min(1),
	builder: z.string().min(1),
	family: z.string().nullable().optional(),
	summary: z.string().nullable().optional(),
	modalities: z.array(z.string()).default([]),
	recipes: z.array(z.unknown()).default([]),
});

const catalogSchema = z.object({
	schema_version: z.literal(1),
	models: z.array(modelSchema),
});

const recommendedSchema = z.object({
	recommended_recipes: z
		.record(z.string(), z.record(z.string(), z.array(z.object({ recipe: z.string() }))))
		.default({}),
});

export interface RecipeModel {
	readonly id: string;
	readonly displayName: string;
	readonly builder: string;
	readonly summary: string;
	readonly modalities: readonly string[];
	readonly recipes: readonly Recipe[];
}

export interface RecipeCatalog {
	readonly models: readonly RecipeModel[];
	/** The ids of NVIDIA's curated recipes (`recommended_catalog.json`). */
	readonly recommended: ReadonlySet<string>;
}

export function parseRecipeCatalog(catalogJson: unknown, recommendedJson?: unknown): RecipeCatalog {
	const catalog = catalogSchema.parse(catalogJson);
	const recommended = recommendedJson ? recommendedSchema.safeParse(recommendedJson) : undefined;
	return {
		models: catalog.models.map((model) => ({
			id: model.id,
			displayName: model.display_name,
			builder: model.builder,
			summary: model.summary ?? "",
			modalities: model.modalities,
			recipes: model.recipes.flatMap((recipe) => {
				const parsed = recipeSchema.safeParse(recipe);
				return parsed.success ? [parsed.data] : [];
			}),
		})),
		recommended: new Set(
			recommended?.success
				? Object.values(recommended.data.recommended_recipes).flatMap((byOs) =>
						Object.values(byOs).flatMap((entries) => entries.map((entry) => entry.recipe)),
					)
				: [],
		),
	};
}

/** Every recipe by id. */
export function recipesById(
	catalog: RecipeCatalog,
): ReadonlyMap<string, { model: RecipeModel; recipe: Recipe }> {
	return new Map(
		catalog.models.flatMap((model) =>
			model.recipes.map((recipe) => [recipe.id, { model, recipe }] as const),
		),
	);
}
