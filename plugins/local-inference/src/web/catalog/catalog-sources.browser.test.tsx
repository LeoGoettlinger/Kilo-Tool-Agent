import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { Navigation } from "@kilo-desktop/plugin-shell/contracts";

import type { ModelCatalogEntry, ModelDownload } from "../../contracts/index";
import {
	ANACONDA_CATALOG,
	bootLocalInferenceHost,
	usageSnapshot,
} from "../../test/local-inference-host";
import { LocalModelServerSettings } from "../settings/LocalModelServerSettings";

afterEach(cleanup);

const NVIDIA = {
	source: "kilo.nvidia/nvidia-models",
	title: "NVIDIA",
	icon: "nvidia",
	access: { status: "signed-in", accountKey: "recipes" },
} as const;

const model = (id: string, name: string): ModelCatalogEntry => ({
	id,
	name,
	description: `${name} description.`,
	numParameters: 1_000_000_000,
	modelType: "Text Generation",
	publisher: "google",
	libraryName: "llama.cpp",
	license: "apache-2.0",
	contextWindowSize: 8_192,
	tags: [],
	quantizations: [
		{
			id: `${id}-q4`,
			method: "Q4_K_M",
			sizeBytes: 4 * 1024 ** 3,
			sha256: "4".repeat(64),
			fileName: "model.gguf",
			files: [{ role: "draft", name: "draft.gguf", sizeBytes: 1024 ** 3, sha256: "d".repeat(64) }],
		},
	],
	capabilities: { chat: true, embedding: false, vision: false, toolCalling: false },
});

describe("several model catalogs", () => {
	it("lists each catalog under Catalog and Local GGUF under Import, without in-dialog tabs", async () => {
		const listCatalog = vi.fn(async (input?: { source?: string }) =>
			input?.source === NVIDIA.source
				? { models: [model("nemotron", "Nemotron")], total: 1 }
				: { models: [model("llama", "Llama")], total: 1 },
		);
		const startDownload = vi.fn(
			async (identity: { source?: string; modelId: string; quantizationId: string }) =>
				({
					...identity,
					status: "downloading",
					transferredBytes: 0,
					totalBytes: 5 * 1024 ** 3,
					percentage: 0,
				}) satisfies ModelDownload,
		);
		const host = await bootLocalInferenceHost({
			handlers: {
				listCatalog,
				startDownload,
				resolveCatalogAccess: async () => undefined,
				listDownloads: async () => [],
				listModels: async () => [],
				status: async () => ({ status: "idle" }),
				settings: async () => ({}),
				usage: async () => usageSnapshot,
				hardwareProfile: async () => ({
					name: "NVIDIA GeForce RTX 5090",
					kind: "dedicated-gpu",
					accelerator: "cuda",
					memoryTotalBytes: 32 * 1024 ** 3,
					systemMemoryTotalBytes: 64 * 1024 ** 3,
					memoryBandwidthGBps: 1792,
				}),
			},
			initialState: { catalogs: [ANACONDA_CATALOG, NVIDIA] },
		});
		const view = host.render(<LocalModelServerSettings />);
		const screen = page.elementLocator(view.baseElement);

		await screen.getByRole("button", { name: "Add model" }).click();
		await expect.element(page.getByText("Catalog", { exact: true })).toBeVisible();
		const anacondaItem = page.getByRole("menuitem", { name: "Anaconda" });
		const nvidiaItem = page.getByRole("menuitem", { name: "NVIDIA" });
		await expect.element(anacondaItem).toBeVisible();
		await expect.element(nvidiaItem).toBeVisible();
		expect(anacondaItem.element().querySelector('[data-slot="anaconda-logo"]')).not.toBeNull();
		expect(nvidiaItem.element().querySelector("svg")).not.toBeNull();
		expect(nvidiaItem.element().querySelector(".lucide-library")).toBeNull();
		await expect.element(page.getByText("Import", { exact: true })).toBeVisible();
		await expect.element(page.getByRole("menuitem", { name: "Local GGUF" })).toBeVisible();

		await anacondaItem.click();
		const anacondaDialog = page.getByRole("dialog", { name: "Anaconda Model Catalog" });
		await expect
			.element(
				anacondaDialog.getByText(
					"Browse models from Anaconda and add them to your local model server.",
				),
			)
			.toBeVisible();
		await expect.element(anacondaDialog.getByRole("row", { name: /Llama/ })).toBeVisible();
		expect(anacondaDialog.getByRole("tab").elements()).toHaveLength(0);
		await anacondaDialog.getByRole("button", { name: "Close" }).click();

		await screen.getByRole("button", { name: "Add model" }).click();
		await page.getByRole("menuitem", { name: "NVIDIA" }).click();
		const nvidiaDialog = page.getByRole("dialog", { name: "NVIDIA Model Catalog" });
		await expect
			.element(
				nvidiaDialog.getByText(
					"Browse models from NVIDIA and add them to your local model server.",
				),
			)
			.toBeVisible();
		await nvidiaDialog.getByRole("row", { name: /Nemotron/ }).click();
		await expect.element(nvidiaDialog.getByText("5 GB", { exact: false }).first()).toBeVisible();
		await nvidiaDialog.getByRole("button", { name: "Add model" }).click();

		await vi.waitFor(() =>
			expect(startDownload).toHaveBeenCalledWith({
				source: NVIDIA.source,
				modelId: "nemotron",
				quantizationId: "nemotron-q4",
			}),
		);
		expect(listCatalog).toHaveBeenCalledWith({ source: NVIDIA.source });
		await expect.element(nvidiaDialog.getByText("Downloading 0%", { exact: true })).toBeVisible();
	});

	it("switches back to the default catalog before applying an install deep link", async () => {
		const host = await bootLocalInferenceHost({
			handlers: {
				listCatalog: async (input?: { source?: string }) =>
					input?.source === NVIDIA.source
						? { models: [model("nemotron", "Nemotron")], total: 1 }
						: { models: [model("llama", "Llama")], total: 1 },
				resolveCatalogAccess: async () => undefined,
				listDownloads: async () => [],
				listModels: async () => [],
				status: async () => ({ status: "idle" }),
				settings: async () => ({}),
				usage: async () => usageSnapshot,
				hardwareProfile: async () => ({
					name: "NVIDIA GeForce RTX 5090",
					kind: "dedicated-gpu",
					accelerator: "cuda",
					memoryTotalBytes: 32 * 1024 ** 3,
					systemMemoryTotalBytes: 64 * 1024 ** 3,
					memoryBandwidthGBps: 1792,
				}),
			},
			initialState: { catalogs: [ANACONDA_CATALOG, NVIDIA] },
		});
		const view = host.render(<LocalModelServerSettings />);
		const screen = page.elementLocator(view.baseElement);

		await screen.getByRole("button", { name: "Add model" }).click();
		await page.getByRole("menuitem", { name: "NVIDIA" }).click();
		const nvidiaDialog = page.getByRole("dialog", { name: "NVIDIA Model Catalog" });
		await expect.element(nvidiaDialog.getByRole("row", { name: /Nemotron/ })).toBeVisible();

		await host.main.kernelSdk.domainObjects.get(Navigation)!.methods.navigate({
			path: "/settings/local-model-server",
			search: { modelAction: "install", model: "llama" },
		});

		const anacondaDialog = page.getByRole("dialog", { name: "Anaconda Model Catalog" });
		await expect.element(anacondaDialog.getByTestId("model-catalog-detail-llama")).toBeVisible();
	});
});
