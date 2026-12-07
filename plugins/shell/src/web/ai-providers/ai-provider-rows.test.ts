import { describe, expect, it } from "vitest";

import type { AiProvider } from "@kilo-desktop/plugin-core/contracts";

import {
	aiProviderSourceLabel,
	filterAiProviders,
	groupAiProviders,
	isEnvironmentSourced,
	POPULAR_AI_PROVIDER_IDS,
} from "./ai-provider-rows";

function provider(id: string, name: string, patch: Partial<AiProvider> = {}): AiProvider {
	return { id, name, connected: true, source: "api", env: [], canDisconnect: true, ...patch };
}

const byId = (...providers: AiProvider[]) =>
	Object.fromEntries(providers.map((entry) => [entry.id, entry]));

const ids = (providers: readonly AiProvider[]) => providers.map((entry) => entry.id);

describe("groupAiProviders", () => {
	it("lists connected AI providers alphabetically by name", () => {
		const { listed } = groupAiProviders(
			byId(
				provider("openai", "OpenAI"),
				provider("anthropic", "anthropic"),
				provider("groq", "Groq"),
			),
			new Set(),
		);
		expect(ids(listed)).toEqual(["anthropic", "groq", "openai"]);
	});

	it("lists environment and custom AI providers with the stored keys", () => {
		const { listed } = groupAiProviders(
			byId(
				provider("amazon-bedrock", "Amazon Bedrock", { source: "env", canDisconnect: false }),
				provider("vllm", "Local vLLM", { source: "custom" }),
			),
			new Set(),
		);
		expect(ids(listed)).toEqual(["amazon-bedrock", "vllm"]);
	});

	it("leaves out AI providers drawn by a panel and those managed elsewhere", () => {
		const { listed, popular } = groupAiProviders(
			byId(
				provider("kilo", "Kilo Gateway", { source: "kilo" }),
				provider("local-server", "Local Model Server", { source: "plugin" }),
				provider("featured", "Featured"),
				provider("anthropic", "Anthropic", { connected: false }),
				provider("openai", "OpenAI"),
			),
			new Set(["featured", "anthropic"]),
		);
		expect(ids(listed)).toEqual(["openai"]);
		expect(ids(popular)).toEqual([]);
	});

	it("offers popular AI providers in their own order and every other unconnected provider by priority then name", () => {
		const { listed, popular, other } = groupAiProviders(
			byId(
				provider("vercel", "Vercel", { connected: false }),
				provider("anthropic", "Anthropic", { connected: false }),
				provider("openai", "OpenAI"),
				provider("groq", "Groq", { connected: false }),
				provider("mistral", "Mistral", { connected: false, priority: 1 }),
				provider("cohere", "Cohere", { connected: false }),
				provider("anaconda-desktop", "Anaconda Desktop", { connected: false, priority: 0 }),
			),
			new Set(),
		);
		expect(ids(listed)).toEqual(["openai"]);
		expect(ids(popular)).toEqual(["anthropic", "vercel"]);
		expect(ids(other)).toEqual(["mistral", "cohere", "groq"]);
		expect(POPULAR_AI_PROVIDER_IDS[0]).toBe("amazon-bedrock");
		expect(POPULAR_AI_PROVIDER_IDS).not.toContain("deepseek");
		expect(POPULAR_AI_PROVIDER_IDS).not.toContain("kilo");
	});
});

describe("filterAiProviders", () => {
	it("matches by name, id, or description case-insensitively", () => {
		const list = [
			provider("amazon-bedrock", "Amazon Bedrock", {
				connected: false,
				description: "AWS foundation models",
			}),
			provider("groq", "Groq", { connected: false }),
		];
		expect(ids(filterAiProviders(list, "bedrock"))).toEqual(["amazon-bedrock"]);
		expect(ids(filterAiProviders(list, "AWS"))).toEqual(["amazon-bedrock"]);
		expect(ids(filterAiProviders(list, "groq"))).toEqual(["groq"]);
		expect(ids(filterAiProviders(list, "   "))).toEqual(["amazon-bedrock", "groq"]);
	});
});

describe("aiProviderSourceLabel", () => {
	it("labels stored keys, OAuth/ChatGPT, env vars, custom endpoints and autoloaded credentials distinctly", () => {
		expect(aiProviderSourceLabel({ source: "api" })).toBe("API key");
		expect(aiProviderSourceLabel({ id: "openai", source: "oauth" })).toBe("ChatGPT");
		expect(aiProviderSourceLabel({ id: "github-copilot", source: "oauth" })).toBe("OAuth");
		expect(aiProviderSourceLabel({ source: "env" })).toBe("Environment Variables");
		expect(aiProviderSourceLabel({ source: "custom" })).toBe("Custom");
		expect(aiProviderSourceLabel({ source: "config" })).toBe("System credentials");
		expect(aiProviderSourceLabel({})).toBe("System credentials");
	});
});

describe("isEnvironmentSourced", () => {
	it("treats environment and config credentials as environment-sourced", () => {
		expect(isEnvironmentSourced({ source: "env" })).toBe(true);
		expect(isEnvironmentSourced({ source: "config" })).toBe(true);
		expect(isEnvironmentSourced({ source: "api" })).toBe(false);
		expect(isEnvironmentSourced({ source: "oauth" })).toBe(false);
		expect(isEnvironmentSourced({ source: "custom" })).toBe(false);
	});
});
