import {
	createElement,
	type ComponentProps,
	type ComponentType,
	type CSSProperties,
	type ReactElement,
	type ReactNode,
} from "react";
// Deep-import Mono/Color SVGs only — the package barrel pulls `@lobehub/ui` / `antd`.
import Ai21Mono from "@lobehub/icons/es/Ai21/components/Mono.js";
import Ai302Color from "@lobehub/icons/es/Ai302/components/Color.js";
import Ai302Mono from "@lobehub/icons/es/Ai302/components/Mono.js";
import AiHubMixColor from "@lobehub/icons/es/AiHubMix/components/Color.js";
import AiHubMixMono from "@lobehub/icons/es/AiHubMix/components/Mono.js";
import AlibabaColor from "@lobehub/icons/es/Alibaba/components/Color.js";
import AlibabaMono from "@lobehub/icons/es/Alibaba/components/Mono.js";
import AnthropicMono from "@lobehub/icons/es/Anthropic/components/Mono.js";
import ApertisColor from "@lobehub/icons/es/Apertis/components/Color.js";
import ApertisMono from "@lobehub/icons/es/Apertis/components/Mono.js";
import AzureColor from "@lobehub/icons/es/Azure/components/Color.js";
import AzureMono from "@lobehub/icons/es/Azure/components/Mono.js";
import BasetenMono from "@lobehub/icons/es/Baseten/components/Mono.js";
import BedrockColor from "@lobehub/icons/es/Bedrock/components/Color.js";
import BedrockMono from "@lobehub/icons/es/Bedrock/components/Mono.js";
import CerebrasColor from "@lobehub/icons/es/Cerebras/components/Color.js";
import CerebrasMono from "@lobehub/icons/es/Cerebras/components/Mono.js";
import ChutesMono from "@lobehub/icons/es/Chutes/components/Mono.js";
import CloudflareColor from "@lobehub/icons/es/Cloudflare/components/Color.js";
import CloudflareMono from "@lobehub/icons/es/Cloudflare/components/Mono.js";
import CohereColor from "@lobehub/icons/es/Cohere/components/Color.js";
import CohereMono from "@lobehub/icons/es/Cohere/components/Mono.js";
import DeepInfraColor from "@lobehub/icons/es/DeepInfra/components/Color.js";
import DeepInfraMono from "@lobehub/icons/es/DeepInfra/components/Mono.js";
import DeepSeekColor from "@lobehub/icons/es/DeepSeek/components/Color.js";
import DeepSeekMono from "@lobehub/icons/es/DeepSeek/components/Mono.js";
import DigitalOceanMono from "@lobehub/icons/es/DigitalOcean/components/Mono.js";
import FireworksColor from "@lobehub/icons/es/Fireworks/components/Color.js";
import FireworksMono from "@lobehub/icons/es/Fireworks/components/Mono.js";
import FriendliMono from "@lobehub/icons/es/Friendli/components/Mono.js";
import GeminiColor from "@lobehub/icons/es/Gemini/components/Color.js";
import GeminiMono from "@lobehub/icons/es/Gemini/components/Mono.js";
import GithubMono from "@lobehub/icons/es/Github/components/Mono.js";
import GithubCopilotMono from "@lobehub/icons/es/GithubCopilot/components/Mono.js";
import GoogleColor from "@lobehub/icons/es/Google/components/Color.js";
import GoogleMono from "@lobehub/icons/es/Google/components/Mono.js";
import GroqMono from "@lobehub/icons/es/Groq/components/Mono.js";
import HuggingFaceColor from "@lobehub/icons/es/HuggingFace/components/Color.js";
import HuggingFaceMono from "@lobehub/icons/es/HuggingFace/components/Mono.js";
import HyperbolicColor from "@lobehub/icons/es/Hyperbolic/components/Color.js";
import HyperbolicMono from "@lobehub/icons/es/Hyperbolic/components/Mono.js";
import InceptionMono from "@lobehub/icons/es/Inception/components/Mono.js";
import KiloCodeMono from "@lobehub/icons/es/KiloCode/components/Mono.js";
import KimiColor from "@lobehub/icons/es/Kimi/components/Color.js";
import KimiMono from "@lobehub/icons/es/Kimi/components/Mono.js";
import LambdaMono from "@lobehub/icons/es/Lambda/components/Mono.js";
import LmStudioMono from "@lobehub/icons/es/LmStudio/components/Mono.js";
import MinimaxColor from "@lobehub/icons/es/Minimax/components/Color.js";
import MinimaxMono from "@lobehub/icons/es/Minimax/components/Mono.js";
import MistralColor from "@lobehub/icons/es/Mistral/components/Color.js";
import MistralMono from "@lobehub/icons/es/Mistral/components/Mono.js";
import ModelScopeColor from "@lobehub/icons/es/ModelScope/components/Color.js";
import ModelScopeMono from "@lobehub/icons/es/ModelScope/components/Mono.js";
import MoonshotMono from "@lobehub/icons/es/Moonshot/components/Mono.js";
import MorphColor from "@lobehub/icons/es/Morph/components/Color.js";
import MorphMono from "@lobehub/icons/es/Morph/components/Mono.js";
import NebiusMono from "@lobehub/icons/es/Nebius/components/Mono.js";
import NovitaColor from "@lobehub/icons/es/Novita/components/Color.js";
import NovitaMono from "@lobehub/icons/es/Novita/components/Mono.js";
import NvidiaColor from "@lobehub/icons/es/Nvidia/components/Color.js";
import NvidiaMono from "@lobehub/icons/es/Nvidia/components/Mono.js";
import OllamaMono from "@lobehub/icons/es/Ollama/components/Mono.js";
import OpenAIMono from "@lobehub/icons/es/OpenAI/components/Mono.js";
import OpenCodeMono from "@lobehub/icons/es/OpenCode/components/Mono.js";
import OpenRouterColor from "@lobehub/icons/es/OpenRouter/components/Color.js";
import OpenRouterMono from "@lobehub/icons/es/OpenRouter/components/Mono.js";
import PerplexityColor from "@lobehub/icons/es/Perplexity/components/Color.js";
import PerplexityMono from "@lobehub/icons/es/Perplexity/components/Mono.js";
import PoeColor from "@lobehub/icons/es/Poe/components/Color.js";
import PoeMono from "@lobehub/icons/es/Poe/components/Mono.js";
import ReplicateMono from "@lobehub/icons/es/Replicate/components/Mono.js";
import SambaNovaColor from "@lobehub/icons/es/SambaNova/components/Color.js";
import SambaNovaMono from "@lobehub/icons/es/SambaNova/components/Mono.js";
import SiliconCloudColor from "@lobehub/icons/es/SiliconCloud/components/Color.js";
import SiliconCloudMono from "@lobehub/icons/es/SiliconCloud/components/Mono.js";
import SnowflakeColor from "@lobehub/icons/es/Snowflake/components/Color.js";
import SnowflakeMono from "@lobehub/icons/es/Snowflake/components/Mono.js";
import TogetherColor from "@lobehub/icons/es/Together/components/Color.js";
import TogetherMono from "@lobehub/icons/es/Together/components/Mono.js";
import UpstageColor from "@lobehub/icons/es/Upstage/components/Color.js";
import UpstageMono from "@lobehub/icons/es/Upstage/components/Mono.js";
import V0Mono from "@lobehub/icons/es/V0/components/Mono.js";
import VeniceColor from "@lobehub/icons/es/Venice/components/Color.js";
import VeniceMono from "@lobehub/icons/es/Venice/components/Mono.js";
import VercelMono from "@lobehub/icons/es/Vercel/components/Mono.js";
import VertexAIColor from "@lobehub/icons/es/VertexAI/components/Color.js";
import VertexAIMono from "@lobehub/icons/es/VertexAI/components/Mono.js";
import WorkersAIColor from "@lobehub/icons/es/WorkersAI/components/Color.js";
import WorkersAIMono from "@lobehub/icons/es/WorkersAI/components/Mono.js";
import XAIMono from "@lobehub/icons/es/XAI/components/Mono.js";
import ZAIMono from "@lobehub/icons/es/ZAI/components/Mono.js";
import ZenMuxMono from "@lobehub/icons/es/ZenMux/components/Mono.js";
import ZhipuColor from "@lobehub/icons/es/Zhipu/components/Color.js";
import ZhipuMono from "@lobehub/icons/es/Zhipu/components/Mono.js";
import { ServerIcon } from "lucide-react";

import { AnacondaLogo } from "@kilo-desktop/ui/components/anaconda-logo";
import { cn } from "@kilo-desktop/ui/lib/utils";

import { resolveProviderIconId } from "../lib/provider-icon-id.js";

const ANACONDA_BRAND_GREEN = "#07ca4a";

type LobeIcon = ComponentType<{
	size?: number | string;
	className?: string;
	style?: CSSProperties;
	"aria-hidden"?: boolean | "true" | "false";
	"aria-label"?: string;
	role?: string;
}>;

function AnacondaMono({ size, className, style, "aria-label": ariaLabel }: LobeIconProps) {
	return (
		<AnacondaLogo
			className={className}
			label={ariaLabel}
			style={size === undefined ? style : { width: size, height: size, ...style }}
		/>
	);
}

function AnacondaColor({ size, className, style, "aria-label": ariaLabel }: LobeIconProps) {
	return (
		<AnacondaLogo
			className={className}
			label={ariaLabel}
			fill={ANACONDA_BRAND_GREEN}
			style={size === undefined ? style : { width: size, height: size, ...style }}
		/>
	);
}

// @lobehub/icons draws the NVIDIA mark from x=2..24 inside 0..24 (2 units of
// dead space on the left, 0 on the right). Tightening the viewBox centers it
// horizontally and aligns its left/right edges with square marks like Anaconda.
function NvidiaMonoCentered(props: LobeIconProps) {
	return <NvidiaMono {...props} viewBox="2 1 22 22" />;
}

function NvidiaColorCentered(props: LobeIconProps) {
	return <NvidiaColor {...props} viewBox="2 1 22 22" />;
}

type ProviderIconEntry = {
	mono: LobeIcon;
	/** Multi-color brand mark when lobehub ships one; otherwise mono is used. */
	color?: LobeIcon;
};

/**
 * Registry keyed by lobehub / aliased provider id.
 * Keep this explicit so unused brands stay tree-shaken out of the bundle.
 */
const PROVIDER_ICONS: Record<string, ProviderIconEntry> = {
	ai21: { mono: Ai21Mono },
	ai302: { mono: Ai302Mono, color: Ai302Color },
	aihubmix: { mono: AiHubMixMono, color: AiHubMixColor },
	alibaba: { mono: AlibabaMono, color: AlibabaColor },
	anaconda: { mono: AnacondaMono, color: AnacondaColor },
	anthropic: { mono: AnthropicMono },
	apertis: { mono: ApertisMono, color: ApertisColor },
	azure: { mono: AzureMono, color: AzureColor },
	baseten: { mono: BasetenMono },
	bedrock: { mono: BedrockMono, color: BedrockColor },
	cerebras: { mono: CerebrasMono, color: CerebrasColor },
	chutes: { mono: ChutesMono },
	cloudflare: { mono: CloudflareMono, color: CloudflareColor },
	cohere: { mono: CohereMono, color: CohereColor },
	deepinfra: { mono: DeepInfraMono, color: DeepInfraColor },
	deepseek: { mono: DeepSeekMono, color: DeepSeekColor },
	digitalocean: { mono: DigitalOceanMono },
	fireworks: { mono: FireworksMono, color: FireworksColor },
	friendli: { mono: FriendliMono },
	gemini: { mono: GeminiMono, color: GeminiColor },
	github: { mono: GithubMono },
	githubcopilot: { mono: GithubCopilotMono },
	google: { mono: GoogleMono, color: GoogleColor },
	groq: { mono: GroqMono },
	huggingface: { mono: HuggingFaceMono, color: HuggingFaceColor },
	hyperbolic: { mono: HyperbolicMono, color: HyperbolicColor },
	inception: { mono: InceptionMono },
	kilocode: { mono: KiloCodeMono },
	kimi: { mono: KimiMono, color: KimiColor },
	lambda: { mono: LambdaMono },
	lmstudio: { mono: LmStudioMono },
	local: { mono: ServerIcon },
	minimax: { mono: MinimaxMono, color: MinimaxColor },
	mistral: { mono: MistralMono, color: MistralColor },
	modelscope: { mono: ModelScopeMono, color: ModelScopeColor },
	moonshot: { mono: MoonshotMono },
	morph: { mono: MorphMono, color: MorphColor },
	nebius: { mono: NebiusMono },
	novita: { mono: NovitaMono, color: NovitaColor },
	nvidia: { mono: NvidiaMonoCentered, color: NvidiaColorCentered },
	ollama: { mono: OllamaMono },
	openai: { mono: OpenAIMono },
	opencode: { mono: OpenCodeMono },
	openrouter: { mono: OpenRouterMono, color: OpenRouterColor },
	perplexity: { mono: PerplexityMono, color: PerplexityColor },
	poe: { mono: PoeMono, color: PoeColor },
	replicate: { mono: ReplicateMono },
	sambanova: { mono: SambaNovaMono, color: SambaNovaColor },
	siliconflow: { mono: SiliconCloudMono, color: SiliconCloudColor },
	snowflake: { mono: SnowflakeMono, color: SnowflakeColor },
	together: { mono: TogetherMono, color: TogetherColor },
	upstage: { mono: UpstageMono, color: UpstageColor },
	v0: { mono: V0Mono },
	venice: { mono: VeniceMono, color: VeniceColor },
	vercel: { mono: VercelMono },
	vertexai: { mono: VertexAIMono, color: VertexAIColor },
	workersai: { mono: WorkersAIMono, color: WorkersAIColor },
	xai: { mono: XAIMono },
	zai: { mono: ZAIMono },
	zenmux: { mono: ZenMuxMono },
	zhipu: { mono: ZhipuMono, color: ZhipuColor },
};

type ProviderIconVariant = "mono" | "color";

function initialsFromLabel(label: string): string {
	const parts = label.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) {
		return "?";
	}
	if (parts.length === 1) {
		return parts[0]!.slice(0, 2).toUpperCase();
	}
	return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

type LobeIconProps = ComponentProps<LobeIcon>;

/**
 * The registered icon as an element, or null when none is registered. Built
 * with `createElement` from the module-level registry so render never picks a
 * component type into a local.
 */
function renderRegisteredIcon(
	entry: ProviderIconEntry | undefined,
	variant: ProviderIconVariant,
	props: LobeIconProps,
): ReactElement | null {
	if (!entry) {
		return null;
	}
	switch (variant) {
		case "color":
			return createElement(entry.color ?? entry.mono, props);
		case "mono":
			return createElement(entry.mono, props);
		default: {
			const _exhaustive: never = variant;
			return _exhaustive;
		}
	}
}

type ProviderIconProps = {
	/** Provider id (e.g. `anthropic`, `amazon-bedrock`, `kilo`). */
	provider: string;
	/**
	 * `mono` uses currentColor. `color` uses the brand mark when lobehub
	 * provides one, otherwise falls back to mono.
	 */
	variant?: ProviderIconVariant;
	size?: number;
	className?: string;
	/** Accessible name; omit when a visible label is adjacent. */
	title?: string;
	/**
	 * Shown when no lobehub icon is registered. Prefer a short display name
	 * (used for initials) or a custom node.
	 */
	fallback?: ReactNode;
	/** Label used to derive initials when `fallback` is omitted. Defaults to `provider`. */
	fallbackLabel?: string;
};

/**
 * Brand icon for an AI provider. Unknown providers fall back to initials
 * (or a custom `fallback`).
 */
export function ProviderIcon({
	provider,
	variant = "mono",
	size = 20,
	className,
	title,
	fallback,
	fallbackLabel,
}: ProviderIconProps) {
	const icon = renderRegisteredIcon(PROVIDER_ICONS[resolveProviderIconId(provider)], variant, {
		size,
		className: cn("shrink-0", className),
		...(title ? { "aria-label": title, role: "img" as const } : { "aria-hidden": true }),
	});
	if (icon) {
		return icon;
	}

	if (fallback !== undefined) {
		return <>{fallback}</>;
	}

	const label = fallbackLabel ?? provider;
	return (
		<span
			className={cn(
				"text-muted-foreground inline-flex shrink-0 items-center justify-center text-[10px] font-semibold tracking-wide uppercase",
				className,
			)}
			style={{ width: size, height: size }}
			{...(title ? { "aria-label": title, role: "img" as const } : { "aria-hidden": true })}
		>
			{initialsFromLabel(label)}
		</span>
	);
}
