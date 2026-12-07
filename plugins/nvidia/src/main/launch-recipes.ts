import type {
	LocalModel,
	ModelLaunchRecipeSource,
} from "@kilo-desktop/plugin-local-inference/contracts";

import { NVIDIA_MODEL_CATALOG_SOURCE } from "../contracts";
import { buildLaunchRecipe } from "./recipes/launch-recipe";
import { recipesById, type RecipeCatalog } from "./recipes/recipe-catalog";
import type { RecipeStore } from "./recipes/RecipeStore";

function localFile(model: LocalModel, role: "draft" | "mmproj"): string | undefined {
	return model.catalog?.files?.find((file) => file.role === role)?.path;
}

/**
 * NVIDIA's recipes as a `kilo.local-inference/launch-recipe`: a model
 * downloaded from the NVIDIA catalog runs with its recipe's llama.cpp flags,
 * context size and sampling, pointed at its downloaded draft and projector.
 * Recipes come from the store's current catalog (the disk cache until the
 * network answers); the router reconciles when it changes.
 */
export function createNvidiaLaunchRecipes(
	recipes: Pick<RecipeStore, "current" | "subscribe">,
): ModelLaunchRecipeSource {
	let indexed: { catalog: RecipeCatalog; byId: ReturnType<typeof recipesById> } | undefined;
	const lookup = (id: string) => {
		const catalog = recipes.current();
		if (!catalog) return undefined;
		if (indexed?.catalog !== catalog) indexed = { catalog, byId: recipesById(catalog) };
		return indexed.byId.get(id);
	};
	return {
		recipeFor(model) {
			if (model.catalog?.source !== NVIDIA_MODEL_CATALOG_SOURCE) return null;
			const found = lookup(model.catalog.quantizationId);
			if (!found || found.recipe.backend !== "llama-cpp") return null;
			return buildLaunchRecipe(found.recipe, "NVIDIA recipe", {
				draft: localFile(model, "draft"),
				mmproj: localFile(model, "mmproj"),
			});
		},
		subscribe: (onChange) => recipes.subscribe(onChange),
	};
}
