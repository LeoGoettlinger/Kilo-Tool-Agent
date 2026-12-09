import type {
	AiProvider,
	AiProviderAuthMethod,
	AiProviderAuthPrompt,
} from "@kilo-desktop/plugin-core/contracts";

export const LOCAL_PROVIDER_API_KEY_PLACEHOLDER = "local";

const LOCAL_OPTIONAL_API_KEY_PROVIDERS: ReadonlySet<string> = new Set(["lmstudio", "atomic-chat"]);

const BEDROCK_FALLBACK_METHODS: readonly AiProviderAuthMethod[] = [
	{
		type: "api",
		label: "AWS access keys",
		prompts: [
			{
				type: "text",
				key: "secretAccessKey",
				message: "AWS secret access key",
				placeholder: "Secret access key",
			},
			{
				type: "text",
				key: "sessionToken",
				message: "AWS session token (optional)",
				placeholder: "Session token for temporary credentials",
			},
			{
				type: "text",
				key: "region",
				message: "AWS region",
				placeholder: "e.g. us-east-1",
			},
		],
	},
	{
		type: "api",
		label: "Bedrock API key",
	},
];

const VERTEX_FALLBACK_METHODS: readonly AiProviderAuthMethod[] = [
	{
		type: "api",
		label: "Google Cloud service account",
		prompts: [
			{
				type: "text",
				key: "project",
				message: "Google Cloud project ID (optional)",
				placeholder: "Uses project_id from the JSON by default",
			},
			{
				type: "text",
				key: "location",
				message: "Vertex AI location",
				placeholder: "e.g. us-central1 or global",
			},
		],
	},
];

const DEFAULT_API_KEY_METHOD: readonly AiProviderAuthMethod[] = [{ type: "api", label: "API key" }];

/** Auth methods available for connecting `provider`, keeping Kilo's exact method indices intact. */
export function resolveProviderAuthMethods(
	provider: Pick<AiProvider, "id" | "authMethods">,
): readonly AiProviderAuthMethod[] {
	if (provider.authMethods && provider.authMethods.length > 0) return provider.authMethods;
	if (provider.id === "amazon-bedrock") return BEDROCK_FALLBACK_METHODS;
	if (provider.id === "google-vertex") return VERTEX_FALLBACK_METHODS;
	return DEFAULT_API_KEY_METHOD;
}

export function isLocalOptionalApiKeyProvider(providerId: string): boolean {
	return LOCAL_OPTIONAL_API_KEY_PROVIDERS.has(providerId);
}

export function isBedrockAccessKeysMethod(
	providerId: string,
	method: AiProviderAuthMethod | undefined,
): boolean {
	return (
		providerId === "amazon-bedrock" &&
		method?.prompts?.some((prompt) => prompt.key === "secretAccessKey") === true
	);
}

export function isVertexServiceAccountMethod(
	providerId: string,
	method: AiProviderAuthMethod | undefined,
): boolean {
	return providerId === "google-vertex" && method?.type === "api";
}

/**
 * True when the provider's API auth is a single plain API key with no metadata
 * prompts, so replacing the key alone in `ProviderApiKeyEditor` will not wipe
 * stored `metadata` or bypass structured credential validation.
 */
export function supportsPlainApiKeyEdit(provider: Pick<AiProvider, "id" | "authMethods">): boolean {
	if (isLocalOptionalApiKeyProvider(provider.id)) return false;
	const apiMethods = resolveProviderAuthMethods(provider).filter((method) => method.type === "api");
	if (apiMethods.length !== 1) return false;
	const only = apiMethods[0];
	if (!only || isVertexServiceAccountMethod(provider.id, only)) return false;
	return !only.prompts || only.prompts.length === 0;
}

export function isPromptVisible(
	prompt: AiProviderAuthPrompt,
	values: Readonly<Record<string, string>>,
): boolean {
	if (!prompt.when) return true;
	const current = values[prompt.when.key] ?? "";
	return prompt.when.op === "eq" ? current === prompt.when.value : current !== prompt.when.value;
}

export function isPromptOptional(
	providerId: string,
	method: AiProviderAuthMethod | undefined,
	prompt: AiProviderAuthPrompt,
): boolean {
	if (isBedrockAccessKeysMethod(providerId, method) && prompt.key === "sessionToken") return true;
	if (isVertexServiceAccountMethod(providerId, method) && prompt.key === "project") return true;
	if (providerId === "snowflake-cortex" && prompt.key === "role") return true;
	return false;
}

export function isSecretPrompt(
	providerId: string,
	method: AiProviderAuthMethod | undefined,
	prompt: AiProviderAuthPrompt,
): boolean {
	return (
		isBedrockAccessKeysMethod(providerId, method) &&
		(prompt.key === "secretAccessKey" || prompt.key === "sessionToken")
	);
}

/** Pre-selects the first option for select prompts so dependent `when` prompts render immediately. */
export function initialPromptValues(
	prompts: readonly AiProviderAuthPrompt[] | undefined,
): Record<string, string> {
	const values: Record<string, string> = {};
	for (const prompt of prompts ?? []) {
		if (prompt.type === "select" && prompt.options[0]) {
			values[prompt.key] = prompt.options[0].value;
		}
	}
	return values;
}

export function promptLabel(providerId: string, prompt: AiProviderAuthPrompt): string {
	if (providerId === "azure") {
		if (prompt.key === "endpointType") return "Azure endpoint configuration";
		if (prompt.key === "resourceName") return "Azure resource name";
		if (prompt.key === "baseURL") return "Azure OpenAI endpoint URL";
	}
	return prompt.message;
}

export function promptPlaceholder(
	providerId: string,
	prompt: AiProviderAuthPrompt,
): string | undefined {
	if (providerId === "azure") {
		if (prompt.key === "resourceName") return "e.g. my-models";
		if (prompt.key === "baseURL") return "e.g. https://my-models.openai.azure.com/openai";
	}
	return prompt.type === "text" ? prompt.placeholder : undefined;
}

export function selectOptionLabel(
	providerId: string,
	promptKey: string,
	option: { readonly label: string; readonly value: string; readonly hint?: string | undefined },
): string {
	if (providerId === "azure" && promptKey === "endpointType") {
		if (option.value === "resourceName") {
			return "Resource name (Build the endpoint from your Azure resource name)";
		}
		if (option.value === "baseURL") {
			return "Full endpoint URL (Use a custom Azure OpenAI endpoint)";
		}
	}
	return option.hint ? `${option.label} (${option.hint})` : option.label;
}

/**
 * Extracts a device-flow confirmation code from Kilo's OAuth instructions, such
 * as `"Enter code: ABCD-1234"` or `"Open https://... and enter code: ABCD-1234"`.
 */
export function extractConfirmationCode(instructions: string | undefined): string | null {
	if (!instructions) return null;
	const match = /enter code:\s*([^\s]+)/i.exec(instructions);
	return match?.[1]?.trim() || null;
}

export function parseVertexServiceAccount(raw: string): { projectId?: string } | null {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
		const record = parsed as Record<string, unknown>;
		if (record.type !== "service_account") return null;
		if (typeof record.client_email !== "string" || !record.client_email.trim()) return null;
		if (typeof record.private_key !== "string" || !record.private_key.trim()) return null;
		const projectId =
			typeof record.project_id === "string" && record.project_id.trim()
				? record.project_id.trim()
				: undefined;
		return projectId ? { projectId } : {};
	} catch {
		return null;
	}
}
