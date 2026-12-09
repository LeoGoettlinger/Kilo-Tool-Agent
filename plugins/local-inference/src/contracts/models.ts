import { z } from "zod";

import {
	llamaFlagsSchema,
	localModelSettingsSchema,
	modelContextLengthSchema,
	modelSamplingSettingsSchema,
} from "../shared/settings/model-settings";

export const modelLaunchSamplingSchema = modelSamplingSettingsSchema;

/**
 * How to run one installed model: llama.cpp flags for its preset section and
 * request sampling defaults. The person's own model settings always win.
 */
export const modelLaunchRecipeSchema = z.object({
	/** Shown with the model (e.g. "NVIDIA recipe"). */
	title: z.string().min(1),
	/** Preset flags (`spec-type = draft-mtp`); app-managed flags are dropped. */
	llamaFlags: llamaFlagsSchema.default({}),
	contextLength: modelContextLengthSchema.optional(),
	sampling: modelLaunchSamplingSchema.optional(),
});
export type ModelLaunchRecipe = z.input<typeof modelLaunchRecipeSchema>;

export const localModelSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1).max(200),
	path: z.string().min(1).max(32_768),
	available: z.boolean(),
	addedAt: z.number().int().nonnegative(),
	settings: localModelSettingsSchema.optional(),
	catalog: z
		.object({
			modelId: z.string().min(1),
			quantizationId: z.string().min(1),
			publisher: z.string().min(1).max(200).optional(),
			/** The `model-catalog` contribution key; models added before catalogs were keyed have none. */
			source: z.string().min(1).optional(),
			/** Downloaded files besides `path` a launch recipe may point llama.cpp at (drafts, projectors). */
			files: z
				.array(
					z.object({
						role: z.enum(["shard", "draft", "mmproj"]),
						path: z.string().min(1).max(32_768),
					}),
				)
				.optional(),
		})
		.optional(),
	/** Active launch recipe applied when this model runs (derived from `launch-recipe` contributions; never persisted). */
	launchRecipe: modelLaunchRecipeSchema.optional(),
	managedFile: z.boolean().optional(),
	sizeBytes: z.number().int().positive().optional(),
});

export type LocalModel = z.infer<typeof localModelSchema>;
