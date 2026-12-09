/**
 * kilo.nvidia in main: NVIDIA's recommended GGUF models in the Local Model
 * Server, run the way NVIDIA's local inference recipes say.
 *
 * - The recipes (`RecipeStore`) come from a pinned revision of
 *   NVIDIA/local-ai-inference-recipes, cached under the plugin's storage.
 *   Activation only reads the cache, in the background; the network is
 *   asked the first time the catalog is listed.
 * - `model-catalog` (`nvidia-models`) lists the native llama.cpp recipes that
 *   run on this machine (an NVIDIA RTX GPU on Windows or Linux, read from
 *   `model-server`'s hardware profile), their files pinned on Hugging Face.
 *   It stays hidden (`kilo.nvidia/supported = false`) on unsupported machines.
 * - `launch-recipe` (`nvidia-recipes`) gives models downloaded from that
 *   catalog their recipe's flags and sampling.
 * - Both are behind the `nvidia-models` flag (their manifest `when`).
 * - `KILO_NVIDIA_MODELS_HARDWARE` (e.g. `geforce-rtx:32`) pretends to be an
 *   NVIDIA machine, for development on one that isn't.
 */
import path from "node:path";

import { definePlugin, mainHost, type PluginEntry } from "@kilo-desktop/kernel";
import {
	ModelCatalogPoint,
	ModelLaunchRecipePoint,
	ModelServer,
} from "@kilo-desktop/plugin-local-inference/contracts";

import { NVIDIA_LAUNCH_RECIPES, NVIDIA_MODEL_CATALOG } from "../contracts";
import { HfClient } from "./hf/HfClient";
import { createNvidiaLaunchRecipes } from "./launch-recipes";
import { createNvidiaModelCatalog } from "./model-catalog";
import { RecipeStore } from "./recipes/RecipeStore";
import { parseRecipeTargetOverride, recipeOs, recipeTargetFor } from "./recipes/recipe-target";

export interface NvidiaMainOptions {
	/** Where the recipes are read from (the pinned GitHub revision by default). */
	readonly recipesBaseUrl?: string;
	/** Hugging Face's API (huggingface.co by default). */
	readonly huggingFaceBaseUrl?: string;
	readonly platform?: NodeJS.Platform;
	/** A pretend machine (`KILO_NVIDIA_MODELS_HARDWARE` by default); see `parseRecipeTargetOverride`. */
	readonly hardwareOverride?: string | undefined;
}

export function createNvidiaMainEntry(options: NvidiaMainOptions = {}): PluginEntry {
	return definePlugin({
		register(sdk) {
			const host = mainHost(sdk);
			const recipes = new RecipeStore({
				fetch: host.net.fetch,
				cacheDir: path.join(host.storage.dir, "recipes"),
				logger: sdk.logger,
				...(options.recipesBaseUrl ? { baseUrl: options.recipesBaseUrl } : {}),
			});
			const hf = new HfClient({
				fetch: host.net.fetch,
				...(options.huggingFaceBaseUrl ? { baseUrl: options.huggingFaceBaseUrl } : {}),
			});
			const targetOverride = parseRecipeTargetOverride(
				"hardwareOverride" in options
					? options.hardwareOverride
					: process.env["KILO_NVIDIA_MODELS_HARDWARE"],
			);
			const platform = options.platform ?? process.platform;
			let disposed = false;
			sdk.onDispose(() => {
				disposed = true;
			});

			const readTarget = async () => {
				if (targetOverride) return targetOverride;
				if (!recipeOs(platform)) return null;
				const server = sdk.domainObjects.get(ModelServer);
				const profile = server
					? await server.methods.hardwareProfile(undefined).catch(() => null)
					: null;
				return recipeTargetFor(profile, platform);
			};

			if (targetOverride) {
				sdk.context.set("supported", true);
			} else if (!recipeOs(platform)) {
				sdk.context.set("supported", false);
			} else {
				sdk.context.set("supported", false);
				void readTarget().then((target) => {
					if (!disposed) sdk.context.set("supported", target !== null);
				});
			}

			sdk.extensions.implement(
				ModelCatalogPoint,
				NVIDIA_MODEL_CATALOG,
				createNvidiaModelCatalog({
					recipes,
					hf,
					logger: sdk.logger,
					target: readTarget,
				}),
			);
			sdk.extensions.implement(
				ModelLaunchRecipePoint,
				NVIDIA_LAUNCH_RECIPES,
				createNvidiaLaunchRecipes(recipes),
			);
			void recipes.loadCached();
		},
	});
}
