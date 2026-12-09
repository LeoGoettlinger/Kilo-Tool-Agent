import { POPULAR_AI_PROVIDER_IDS, type AiProvider } from "@kilo-desktop/plugin-core/contracts";

export { POPULAR_AI_PROVIDER_IDS };

/** Catalog providers not offered as add options in Kilo Desktop (local inference is built in). */
const EXCLUDED_CATALOG_PROVIDER_IDS: ReadonlySet<string> = new Set(["anaconda-desktop"]);

export interface AiProviderRows {
	/** Connected AI providers the list shows, by name. */
	readonly listed: readonly AiProvider[];
	/** Recommended AI providers that can still be connected. */
	readonly popular: readonly AiProvider[];
	/** Every other unconnected catalog AI provider, by priority then name. */
	readonly other: readonly AiProvider[];
}

export function isCustom(provider: Pick<AiProvider, "source">): boolean {
	return provider.source === "custom";
}

/**
 * Connected through the environment or Kilo's config rather than credentials
 * the app stored (Amazon Bedrock autoloaded from `AWS_PROFILE`), so it can't be
 * disconnected here: it would come back on the next read.
 */
export function isEnvironmentSourced(provider: Pick<AiProvider, "source">): boolean {
	return provider.source === "env" || provider.source === "config";
}

export function aiProviderSourceLabel(
	provider: Pick<AiProvider, "source"> & { readonly id?: string },
): string {
	if (provider.source === "oauth") return provider.id === "openai" ? "ChatGPT" : "OAuth";
	if (provider.source === "env") return "Environment Variables";
	if (provider.source === "custom") return "Custom";
	if (provider.source === "api") return "API key";
	return "System credentials";
}

/** Kilo's gateway and plugin-contributed AI providers are managed where they come from. */
function isManagedElsewhere(provider: AiProvider): boolean {
	return provider.source === "kilo" || provider.source === "plugin";
}

/** Well-known catalog providers shown ahead of the alphabetical long tail. */
const FEATURED_OTHER_PROVIDER_IDS: ReadonlySet<string> = new Set([
	"github-copilot",
	"xai",
	"azure",
	"azure-cognitive-services",
	"google-vertex",
	"google-vertex-anthropic",
	"deepseek",
	"mistral",
	"groq",
	"perplexity",
	"cohere",
	"togetherai",
	"fireworks-ai",
	"cerebras",
	"cloudflare-workers-ai",
	"cloudflare-ai-gateway",
	"ollama",
	"ollama-cloud",
	"lmstudio",
	"huggingface",
	"nvidia",
	"moonshotai",
	"minimax",
	"venice",
	"alibaba",
	"snowflake-cortex",
	"digitalocean",
	"deepinfra",
	"replicate",
	"baseten",
	"sambanova",
	"hyperbolic",
	"novita-ai",
	"nebius",
	"zai",
	"zhipuai",
	"302ai",
	"poe",
	"siliconflow",
	"upstage",
	"github-models",
]);

const byName = (left: AiProvider, right: AiProvider) =>
	left.name.localeCompare(right.name, undefined, { sensitivity: "base" });

const byPriorityThenName = (left: AiProvider, right: AiProvider) => {
	const leftPriority = left.priority ?? Number.POSITIVE_INFINITY;
	const rightPriority = right.priority ?? Number.POSITIVE_INFINITY;
	if (leftPriority !== rightPriority) return leftPriority - rightPriority;
	const leftFeatured = FEATURED_OTHER_PROVIDER_IDS.has(left.id) ? 0 : 1;
	const rightFeatured = FEATURED_OTHER_PROVIDER_IDS.has(right.id) ? 0 : 1;
	if (leftFeatured !== rightFeatured) return leftFeatured - rightFeatured;
	return byName(left, right);
};

/**
 * Splits `kilo.core/models`' AI providers into the connected ones the list
 * shows (stored keys, OAuth accounts, custom endpoints and environment
 * credentials), the recommended ones still to connect, and every other
 * unconnected catalog provider. AI providers drawn by a panel (`hidden`) and
 * those managed elsewhere are left out of all groups.
 */
export function groupAiProviders(
	aiProviders: Readonly<Record<string, AiProvider>>,
	hidden: ReadonlySet<string>,
): AiProviderRows {
	const shown = Object.values(aiProviders).filter(
		(provider) => !hidden.has(provider.id) && !isManagedElsewhere(provider),
	);
	const listed = shown.filter((provider) => provider.connected).toSorted(byName);
	const popularIds = new Set(POPULAR_AI_PROVIDER_IDS);
	const popular = POPULAR_AI_PROVIDER_IDS.flatMap((id) => {
		const provider = aiProviders[id];
		return provider &&
			!provider.connected &&
			!isCustom(provider) &&
			!hidden.has(id) &&
			!EXCLUDED_CATALOG_PROVIDER_IDS.has(id) &&
			!isManagedElsewhere(provider)
			? [provider]
			: [];
	});
	const other = shown
		.filter(
			(provider) =>
				!provider.connected &&
				!isCustom(provider) &&
				!popularIds.has(provider.id) &&
				!EXCLUDED_CATALOG_PROVIDER_IDS.has(provider.id),
		)
		.toSorted(byPriorityThenName);
	return { listed, popular, other };
}

/** Filters providers by name, id, or description (case-insensitive substring match). */
export function filterAiProviders(
	providers: readonly AiProvider[],
	query: string,
): readonly AiProvider[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return providers;
	return providers.filter(
		(provider) =>
			provider.name.toLowerCase().includes(needle) ||
			provider.id.toLowerCase().includes(needle) ||
			(provider.description?.toLowerCase().includes(needle) ?? false),
	);
}
