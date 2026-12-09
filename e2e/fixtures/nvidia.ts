import { LocalModelServerPage } from "../pages/local-inference/local-model-server-page.js";
import { NvidiaCatalogPage } from "../pages/nvidia/nvidia-catalog-page.js";
import { test as shellTest } from "./shell.js";

export const test = shellTest.extend<{
	localModelServerPage: LocalModelServerPage;
	nvidiaCatalogPage: NvidiaCatalogPage;
}>({
	appIsolationKey: "nvidia-catalog",
	appLaunchEnv: { KILO_NVIDIA_MODELS_HARDWARE: "geforce-rtx:32" },
	// oxlint-disable-next-line no-empty-pattern -- Playwright requires `{}` destructuring
	localModelServerPage: async ({}, use) => {
		await use(new LocalModelServerPage());
	},
	// oxlint-disable-next-line no-empty-pattern -- Playwright requires `{}` destructuring
	nvidiaCatalogPage: async ({}, use) => {
		await use(new NvidiaCatalogPage());
	},
});

export const { expect } = test;
