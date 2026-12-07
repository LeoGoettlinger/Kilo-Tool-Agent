import { describe, expect, it } from "vitest";

import type { AiProviderAuthMethod } from "@kilo-desktop/plugin-core/contracts";

import {
	extractConfirmationCode,
	initialPromptValues,
	isPromptOptional,
	isPromptVisible,
	parseVertexServiceAccount,
	resolveProviderAuthMethods,
	supportsPlainApiKeyEdit,
} from "./provider-auth";

describe("resolveProviderAuthMethods", () => {
	it("returns server-provided auth methods unchanged when present", () => {
		const methods: AiProviderAuthMethod[] = [
			{ type: "oauth", label: "ChatGPT Pro/Plus (browser)" },
			{ type: "oauth", label: "ChatGPT Pro/Plus (headless)" },
			{ type: "api", label: "Manually enter API Key" },
		];
		expect(resolveProviderAuthMethods({ id: "openai", authMethods: methods })).toEqual(methods);
	});

	it("provides Bedrock and Vertex fallback methods when the server omits authMethods", () => {
		expect(resolveProviderAuthMethods({ id: "amazon-bedrock" }).map((m) => m.label)).toEqual([
			"AWS access keys",
			"Bedrock API key",
		]);
		expect(resolveProviderAuthMethods({ id: "google-vertex" }).map((m) => m.label)).toEqual([
			"Google Cloud service account",
		]);
		expect(resolveProviderAuthMethods({ id: "groq" })).toEqual([{ type: "api", label: "API key" }]);
	});
});

describe("extractConfirmationCode", () => {
	it("extracts device flow codes from plain and prefixed instructions", () => {
		expect(extractConfirmationCode("Enter code: ABCD-1234")).toBe("ABCD-1234");
		expect(
			extractConfirmationCode(
				"Open https://accounts.x.ai/device on any device and enter code: WXYZ-9876",
			),
		).toBe("WXYZ-9876");
		expect(
			extractConfirmationCode(
				"Complete authorization in your browser. This window will close automatically.",
			),
		).toBeNull();
		expect(extractConfirmationCode("Sign in with `az login` before continuing.")).toBeNull();
	});
});

describe("prompt helpers", () => {
	it("initializes select prompts to their first option and evaluates when conditions", () => {
		const prompts = [
			{
				type: "select" as const,
				key: "deploymentType",
				message: "Deployment",
				options: [
					{ label: "GitHub.com", value: "github.com" },
					{ label: "GitHub Enterprise", value: "enterprise" },
				],
			},
			{
				type: "text" as const,
				key: "enterpriseUrl",
				message: "Enterprise URL",
				when: { key: "deploymentType", op: "eq" as const, value: "enterprise" },
			},
		];
		const initial = initialPromptValues(prompts);
		expect(initial).toEqual({ deploymentType: "github.com" });
		expect(isPromptVisible(prompts[1]!, initial)).toBe(false);
		expect(isPromptVisible(prompts[1]!, { deploymentType: "enterprise" })).toBe(true);
	});

	it("marks optional cloud prompts appropriately", () => {
		const bedrock = resolveProviderAuthMethods({ id: "amazon-bedrock" })[0]!;
		const sessionToken = bedrock.prompts!.find((p) => p.key === "sessionToken")!;
		const region = bedrock.prompts!.find((p) => p.key === "region")!;
		expect(isPromptOptional("amazon-bedrock", bedrock, sessionToken)).toBe(true);
		expect(isPromptOptional("amazon-bedrock", bedrock, region)).toBe(false);
	});
});

describe("parseVertexServiceAccount", () => {
	it("accepts valid service-account JSON and rejects malformed payloads", () => {
		expect(
			parseVertexServiceAccount(
				JSON.stringify({
					type: "service_account",
					client_email: "bot@proj.iam.gserviceaccount.com",
					private_key: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n",
					project_id: "my-gcp-project",
				}),
			),
		).toEqual({ projectId: "my-gcp-project" });
		expect(parseVertexServiceAccount("not json")).toBeNull();
		expect(parseVertexServiceAccount(JSON.stringify({ type: "authorized_user" }))).toBeNull();
	});
});

describe("supportsPlainApiKeyEdit", () => {
	it("allows plain key edits for standard providers and disables them when metadata or special credentials are required", () => {
		expect(supportsPlainApiKeyEdit({ id: "anthropic" })).toBe(true);
		expect(
			supportsPlainApiKeyEdit({
				id: "openai",
				authMethods: [
					{ type: "oauth", label: "ChatGPT Pro/Plus (browser)" },
					{ type: "api", label: "Manually enter API Key" },
				],
			}),
		).toBe(true);
		expect(
			supportsPlainApiKeyEdit({
				id: "azure",
				authMethods: [
					{
						type: "api",
						label: "API key",
						prompts: [{ type: "text", key: "resourceName", message: "Resource name" }],
					},
				],
			}),
		).toBe(false);
		expect(supportsPlainApiKeyEdit({ id: "amazon-bedrock" })).toBe(false);
		expect(supportsPlainApiKeyEdit({ id: "google-vertex" })).toBe(false);
		expect(supportsPlainApiKeyEdit({ id: "lmstudio" })).toBe(false);
	});
});
