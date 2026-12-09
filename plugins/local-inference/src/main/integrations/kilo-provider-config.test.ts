import { describe, expect, it } from "vitest";

import type { LocalModel } from "../../contracts";
import { createProviderEntry, renderModelPreset } from "./kilo-provider-config";

const models: LocalModel[] = [
	{
		id: "qwen-3-a1b2c3d4",
		name: "Qwen 3",
		path: "/models/Qwen 3.gguf",
		available: true,
		addedAt: 1,
	},
	{
		id: "missing-deadbeef",
		name: "Missing",
		path: "/models/missing.gguf",
		available: false,
		addedAt: 2,
	},
];

describe("local provider configuration", () => {
	it("renders only available models into llama.cpp router presets", () => {
		expect(renderModelPreset(models)).toBe(`[qwen-3-a1b2c3d4]
model = /models/Qwen 3.gguf
`);
	});

	it("renders a model's launch recipe under the person's own settings", () => {
		const recipe = {
			title: "Tuned",
			contextLength: 65_536,
			llamaFlags: {
				"ctx-size": "131072",
				"spec-type": "draft-mtp",
				"n-gpu-layers": "999",
				port: "1",
			},
		};
		expect(renderModelPreset([models[0]!], () => recipe)).toBe(`[qwen-3-a1b2c3d4]
model = /models/Qwen 3.gguf
ctx-size = 131072
n-gpu-layers = 999
spec-type = draft-mtp
`);
		expect(
			renderModelPreset(
				[
					{
						...models[0]!,
						settings: { contextLength: 8192, llamaFlags: { "n-gpu-layers": "20" } },
					},
				],
				() => recipe,
			),
		).toBe(`[qwen-3-a1b2c3d4]
model = /models/Qwen 3.gguf
ctx-size = 8192
n-gpu-layers = 20
spec-type = draft-mtp
`);
	});

	it("drops app-managed and multi-line llamaFlags values to prevent INI injection", () => {
		expect(
			renderModelPreset(
				[
					{
						...models[0]!,
						settings: {
							llamaFlags: {
								"flash-attn": "on\nhost = 0.0.0.0",
								"api-key-file": "/tmp/key",
								"n-gpu-layers": "99",
							},
						},
					},
				],
				() => ({
					title: "Tuned",
					llamaFlags: {
						"spec-type": "draft-mtp\r\npath = /etc",
						"model-url": "https://example.test/m.gguf",
						"batch-size": "2048",
					},
				}),
			),
		).toBe(`[qwen-3-a1b2c3d4]
model = /models/Qwen 3.gguf
batch-size = 2048
n-gpu-layers = 99
`);
	});

	it("writes context length and extra llama.cpp flags into the model preset", () => {
		expect(
			renderModelPreset([
				{
					...models[0]!,
					settings: {
						temperature: 0.2,
						contextLength: 8192,
						maxResponseTokens: 2048,
						llamaFlags: { "n-gpu-layers": "99", "flash-attn": "on" },
					},
				},
			]),
		).toBe(`[qwen-3-a1b2c3d4]
model = /models/Qwen 3.gguf
ctx-size = 8192
flash-attn = on
n-gpu-layers = 99
`);
	});

	it("lets extra arguments override the dedicated context length", () => {
		expect(
			renderModelPreset([
				{
					...models[0]!,
					settings: {
						contextLength: 8192,
						llamaFlags: { "ctx-size": "16384" },
					},
				},
			]),
		).toBe(`[qwen-3-a1b2c3d4]
model = /models/Qwen 3.gguf
ctx-size = 16384
`);
	});

	it("creates one OpenAI-compatible provider containing every available model", () => {
		expect(createProviderEntry(models, "http://127.0.0.1:43123/v1")).toEqual({
			npm: "@ai-sdk/openai-compatible",
			name: "Local",
			options: {
				baseURL: "http://127.0.0.1:43123/v1",
				headers: { Authorization: "Bearer {env:ANACONDA_LOCAL_LLAMA_API_KEY}" },
			},
			models: {
				"qwen-3-a1b2c3d4": {
					name: "Qwen 3",
					modalities: { input: ["text"], output: ["text"] },
				},
			},
		});
	});
});
