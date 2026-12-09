import {
	isAppManagedLlamaFlag,
	isSingleLineLlamaFlagValue,
	llamaFlagAliases,
	modelContextLengthSchema,
	modelSamplingSettingsSchema,
	type ModelLaunchRecipe,
} from "@kilo-desktop/plugin-local-inference/contracts";

import { parseHfFileUrl, type HfFileRef } from "../hf/hf-url";
import type { Recipe } from "./recipe-catalog";
import { parseServeCommand, type ServeFlag } from "./serve-command";

type Sampling = NonNullable<ModelLaunchRecipe["sampling"]>;
type SamplingKey = keyof Sampling;

const SAMPLING_KEYS: readonly SamplingKey[] = [
	"temperature",
	"topP",
	"topK",
	"minP",
	"repeatPenalty",
	"presencePenalty",
];

const SAMPLING_FLAGS = new Map<string, SamplingKey>(
	SAMPLING_KEYS.flatMap((key) => llamaFlagAliases(key).map((alias) => [alias, key] as const)),
);

const CONTEXT_FLAGS = new Set(llamaFlagAliases("contextLength"));

/**
 * Tuning flags from a recipe's `serve.command` that are safe to forward into
 * `models.ini`. File-path, network, auth, and HTTP-serving flags are excluded
 * by omission; `spec-*` / `no-spec-*` speculative-decoding flags (except
 * `spec-draft-model`, which comes from the downloaded draft path) are also allowed.
 */
const ALLOWED_TUNING_FLAGS = new Set([
	"backend-sampling",
	"no-backend-sampling",
	"batch-size",
	"ubatch-size",
	"cache-ram",
	"cache-reuse",
	"cache-type-k",
	"cache-type-v",
	"chat-template-kwargs",
	"cont-batching",
	"no-cont-batching",
	"context-shift",
	"no-context-shift",
	"cpu-moe",
	"n-cpu-moe",
	"defrag-thold",
	"fit",
	"flash-attn",
	"jinja",
	"kv-unified",
	"main-gpu",
	"mlock",
	"n-gpu-layers",
	"n-gpu-layers-draft",
	"n-predict",
	"no-mmap",
	"no-mmproj",
	"no-warmup",
	"override-tensor",
	"parallel",
	"reasoning-budget",
	"reasoning-format",
	"rope-freq-base",
	"rope-freq-scale",
	"rope-scaling",
	"seed",
	"split-mode",
	"swa-full",
	"tensor-split",
	"threads",
	"threads-batch",
]);

const DRAFT_FLAGS = new Set(["spec-draft-model", "hf-repo-draft", "hf-file-draft", "model-draft"]);
const FLAG_NAME = /^[a-z][a-z0-9-]*$/;
const MAX_FLAG_VALUE_LENGTH = 4_096;

function isSpeculativeFlag(name: string): boolean {
	return name.startsWith("spec-") || name.startsWith("no-spec-");
}

function isAllowedRecipeFlag(name: string): boolean {
	if (!FLAG_NAME.test(name) || isAppManagedLlamaFlag(name)) return false;
	if (name === "spec-draft-model" || name === "mmproj" || name === "model-draft") return false;
	return ALLOWED_TUNING_FLAGS.has(name) || isSpeculativeFlag(name);
}

/** Downloaded files a recipe's flags point llama.cpp at. */
export interface RecipeLocalFiles {
	readonly draft?: string | undefined;
	readonly mmproj?: string | undefined;
}

/** Files, draft requirement, and context size extracted once from a recipe. */
export interface InspectedRecipe {
	readonly flags: readonly ServeFlag[];
	readonly files: {
		readonly main: HfFileRef | null;
		readonly draft: HfFileRef | null;
		readonly mmproj: HfFileRef | null;
	};
	readonly wantsDraft: boolean;
	readonly contextLength: number | undefined;
}

function parseContextLength(flags: readonly ServeFlag[]): number | undefined {
	let contextLength: number | undefined;
	for (const { name, value } of flags) {
		if (!CONTEXT_FLAGS.has(name)) continue;
		const parsed = Number.parseInt(value, 10);
		if (modelContextLengthSchema.safeParse(parsed).success) {
			contextLength = parsed;
		}
	}
	return contextLength;
}

/**
 * Single parser for a recipe's `serve.command` and checkpoints so the catalog
 * and launch-recipe builder agree on downloaded files, draft usage, and context.
 */
export function inspectRecipe(recipe: Recipe): InspectedRecipe {
	const flags = parseServeCommand(recipe.serve.command);
	const flag = (name: string) => flags.find((entry) => entry.name === name)?.value;
	const main = parseHfFileUrl(recipe.checkpoint.target);
	let draft = recipe.checkpoint.draft ? parseHfFileUrl(recipe.checkpoint.draft) : null;
	const draftRepo = flag("hf-repo-draft");
	const draftFile = flag("spec-draft-model") ?? flag("hf-file-draft") ?? flag("model-draft");
	if (!draft && draftRepo && draftFile) {
		draft = { repo: draftRepo, revision: "main", path: draftFile };
	}
	const mmprojUrl = flag("mmproj-url");
	const mmproj = mmprojUrl ? parseHfFileUrl(mmprojUrl) : null;
	const wantsDraft = draft !== null || flags.some((entry) => DRAFT_FLAGS.has(entry.name));
	return {
		flags,
		files: { main, draft, mmproj },
		wantsDraft,
		contextLength: parseContextLength(flags),
	};
}

function samplingValue(key: SamplingKey, value: string): number | undefined {
	const number = Number(value);
	if (!Number.isFinite(number)) return undefined;
	const candidate = key === "topK" ? Math.round(number) : number;
	const parsed = modelSamplingSettingsSchema.shape[key].safeParse(candidate);
	return parsed.success ? parsed.data : undefined;
}

function sanitizeFlagValue(value: string): string | undefined {
	const trimmed = value.trim();
	if (
		trimmed.length === 0 ||
		trimmed.length > MAX_FLAG_VALUE_LENGTH ||
		!isSingleLineLlamaFlagValue(trimmed)
	) {
		return undefined;
	}
	return trimmed;
}

/**
 * A recipe's llama-server command as a `launch-recipe`: its allowlisted tuning
 * flags for the preset, its context size and its sampling. The model, draft
 * and projector it downloads from Hugging Face are the local files instead; a
 * recipe that wants a draft model it has no file for runs without speculative
 * decoding rather than failing to start.
 */
export function buildLaunchRecipe(
	recipe: Recipe,
	title: string,
	files: RecipeLocalFiles,
): ModelLaunchRecipe & { readonly llamaFlags: Record<string, string> } {
	const { flags, wantsDraft, contextLength } = inspectRecipe(recipe);
	const llamaFlags: Record<string, string> = {};
	const sampling: Sampling = {};
	for (const { name, value } of flags) {
		const samplingKey = SAMPLING_FLAGS.get(name);
		if (samplingKey) {
			const parsed = samplingValue(samplingKey, value);
			if (parsed !== undefined) sampling[samplingKey] = parsed;
			continue;
		}
		if (CONTEXT_FLAGS.has(name)) continue;
		if (!isAllowedRecipeFlag(name)) continue;
		if (isSpeculativeFlag(name) && wantsDraft && !files.draft) continue;
		if (name === "no-mmproj" && files.mmproj) continue;
		const clean = sanitizeFlagValue(value);
		if (clean !== undefined) llamaFlags[name] = clean;
	}
	const draftPath = files.draft ? sanitizeFlagValue(files.draft) : undefined;
	if (draftPath && wantsDraft) llamaFlags["spec-draft-model"] = draftPath;
	const mmprojPath = files.mmproj ? sanitizeFlagValue(files.mmproj) : undefined;
	if (mmprojPath) llamaFlags["mmproj"] = mmprojPath;
	return {
		title,
		llamaFlags,
		...(contextLength === undefined ? {} : { contextLength }),
		...(Object.keys(sampling).length > 0 ? { sampling } : {}),
	};
}
