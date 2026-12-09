import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { definePlugin, KernelError, type PluginRegistration } from "@kilo-desktop/kernel";
import {
	createMemoryStorage,
	createTestHost,
	createTestKernelPair,
	type TestKernelPair,
} from "@kilo-desktop/kernel/testing";
import localInferenceManifest from "@kilo-desktop/plugin-local-inference/plugin.json";
import {
	LOCAL_INFERENCE_DEFINITIONS,
	ModelCatalogPoint,
	ModelLaunchRecipePoint,
	ModelServer,
	type LocalInferenceHardwareProfile,
	type LocalModel,
} from "@kilo-desktop/plugin-local-inference/contracts";

import manifest from "../../plugin.json";
import { NVIDIA_DEFINITIONS, NVIDIA_MODEL_CATALOG_SOURCE, NVIDIA_MODELS_FLAG } from "../contracts";
import { fakeNetwork } from "../test/fake-hugging-face";
import { createNvidiaMainEntry } from "./entry";

const kernels: TestKernelPair["main"][] = [];
const roots: string[] = [];
afterEach(async () => {
	await Promise.all(kernels.splice(0).map((kernel) => kernel.stop()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const GEFORCE: LocalInferenceHardwareProfile = {
	name: "NVIDIA GeForce RTX 5090",
	kind: "dedicated-gpu",
	accelerator: "cuda",
	memoryTotalBytes: 32 * 1024 ** 3,
	systemMemoryTotalBytes: 64 * 1024 ** 3,
	memoryBandwidthGBps: 1792,
};

/** kilo.local-inference's `model-server` with only the hardware profile answered. */
function localInferenceStandIn(
	profile: LocalInferenceHardwareProfile,
	onHardwareProfile: () => void,
): PluginRegistration {
	return {
		manifest: localInferenceManifest,
		definitions: LOCAL_INFERENCE_DEFINITIONS,
		entry: definePlugin({
			register(sdk) {
				const unused = () => Promise.reject(new KernelError("UNAVAILABLE", "Not in this test."));
				const methods: Record<string, unknown> = Object.fromEntries(
					Object.keys(ModelServer.methods).map((name) => [name, unused]),
				);
				methods["hardwareProfile"] = () => {
					onHardwareProfile();
					return profile;
				};
				sdk.domainObjects.provide(ModelServer, () => ({
					initialState: {
						status: { status: "idle" as const },
						downloads: [],
						catalogs: [],
					},
					methods: methods as never,
				}));
			},
		}),
	};
}

async function boot(
	options: {
		flag?: boolean;
		platform?: NodeJS.Platform;
		profile?: LocalInferenceHardwareProfile;
		hardwareOverride?: string;
	} = {},
) {
	const storageDir = await mkdtemp(path.join(tmpdir(), "kilo-nvidia-"));
	roots.push(storageDir);
	const network = fakeNetwork();
	const hardwareProfile = vi.fn();
	const { main } = await createTestKernelPair({
		main: [
			localInferenceStandIn(options.profile ?? GEFORCE, hardwareProfile),
			{
				manifest,
				definitions: NVIDIA_DEFINITIONS,
				entry: createNvidiaMainEntry({
					recipesBaseUrl: "https://recipes.test/recipes/",
					platform: options.platform ?? "win32",
					hardwareOverride: options.hardwareOverride,
				}),
			},
		],
		renderer: [],
		host: createTestHost({ flagOverrides: { [NVIDIA_MODELS_FLAG]: options.flag ?? true } }),
		mainHostServices: (pluginId) =>
			pluginId === manifest.id
				? { storage: createMemoryStorage(storageDir), net: { fetch: network.fetch } }
				: { storage: createMemoryStorage(`/memory/${pluginId}`) },
	});
	kernels.push(main);
	await main.flush();
	const catalog = () =>
		main.kernelSdk.extensions
			.list(ModelCatalogPoint)
			.find((entry) => entry.key === NVIDIA_MODEL_CATALOG_SOURCE)?.implementation;
	const recipes = () => main.kernelSdk.extensions.list(ModelLaunchRecipePoint)[0]?.implementation;
	return { main, catalog, recipes, network, hardwareProfile };
}

describe("kilo.nvidia in main", () => {
	it("lists NVIDIA's models for this GPU and runs a downloaded one with its recipe", async () => {
		const { catalog, recipes } = await boot();

		const { models } = await catalog()!.list();
		expect(models.map((model) => model.id)).toEqual(["qwen/qwen3.8-27b", "google/gemma-4-26b-a4b"]);

		const quantizationId =
			"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/30gb/q4-k-m/vision-dflash2";
		const model: LocalModel = {
			id: "qwen",
			name: "Qwen",
			path: "/models/q/Qwen3.8-27B-UD-Q4_K_M.gguf",
			available: true,
			addedAt: 1,
			catalog: {
				source: NVIDIA_MODEL_CATALOG_SOURCE,
				modelId: "qwen/qwen3.8-27b",
				quantizationId,
				files: [
					{ role: "draft", path: "/models/q/draft.gguf" },
					{ role: "mmproj", path: "/models/q/mmproj-F16.gguf" },
				],
			},
		};
		expect(recipes()!.recipeFor(model)).toMatchObject({
			title: "NVIDIA recipe",
			contextLength: 163_840,
			llamaFlags: {
				"spec-type": "draft-dflash",
				"spec-draft-model": "/models/q/draft.gguf",
				mmproj: "/models/q/mmproj-F16.gguf",
			},
		});
		expect(
			recipes()!.recipeFor({ ...model, catalog: { ...model.catalog!, source: "other" } }),
		).toBe(null);
	});

	it("hides its catalog on a machine without an NVIDIA GPU or on macOS", async () => {
		const nonNvidia = await boot({
			profile: {
				...GEFORCE,
				name: "AMD Radeon RX 7900",
				accelerator: "cpu",
				kind: "system-memory",
			},
		});
		expect(nonNvidia.catalog()).toBeUndefined();

		const mac = await boot({
			platform: "darwin",
			profile: { ...GEFORCE, name: "Apple M4 Max", accelerator: "metal", kind: "unified-memory" },
		});
		expect(mac.catalog()).toBeUndefined();
	});

	it("pretends to be the machine a development override names", async () => {
		const { catalog } = await boot({
			platform: "darwin",
			profile: { ...GEFORCE, name: "Apple M4 Max", accelerator: "metal", kind: "unified-memory" },
			hardwareOverride: "geforce-rtx:24",
		});

		const { models } = await catalog()!.list();
		expect(models.map((model) => model.id)).toEqual(["qwen/qwen3.8-27b", "google/gemma-4-26b-a4b"]);
	});

	it("contributes nothing and skips hardware probing while its flag is off", async () => {
		const { catalog, recipes, network, hardwareProfile } = await boot({ flag: false });

		expect(catalog()).toBeUndefined();
		expect(recipes()).toBeUndefined();
		expect(network.requests).toEqual([]);
		expect(hardwareProfile).not.toHaveBeenCalled();
	});
});
