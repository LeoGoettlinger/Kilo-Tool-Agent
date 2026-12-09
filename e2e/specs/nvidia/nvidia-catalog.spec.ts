import { test } from "../../fixtures/nvidia.js";

test.describe("NVIDIA models", () => {
	test("adds an NVIDIA catalog option to the Local Model Server Add model menu @smoke", async ({
		appShellPage,
		localModelServerPage,
		nvidiaCatalogPage,
	}) => {
		await appShellPage.verifyShellIsLoaded();
		await appShellPage.openSettings();
		await localModelServerPage.open();
		await nvidiaCatalogPage.openNvidiaCatalog();
	});
});
