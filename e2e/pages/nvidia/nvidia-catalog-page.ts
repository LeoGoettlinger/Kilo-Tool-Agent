import { click, expectElementToBeVisible, getLocatorByTestId } from "@anaconda/playwright-utils";

/**
 * kilo.nvidia's catalog, under the Catalog section of kilo.local-inference's
 * Add model menu (Settings → Local Model Server → Add model → Catalog → NVIDIA).
 * Both `local-model-catalog` and `nvidia-models` are on in `package:e2e` builds.
 */
export class NvidiaCatalogPage {
	private readonly addModel = () => getLocatorByTestId("local-model-server-add-model");
	private readonly nvidiaCatalog = () =>
		getLocatorByTestId("local-model-server-open-catalog-kilo.nvidia/nvidia-models");
	private readonly catalogDialog = () => getLocatorByTestId("local-model-catalog-dialog");
	private readonly catalog = () => getLocatorByTestId("local-model-catalog");

	/** Opens the NVIDIA catalog directly from the Add model menu. */
	async openNvidiaCatalog(): Promise<void> {
		await click(this.addModel());
		await expectElementToBeVisible(
			this.nvidiaCatalog(),
			"Add model should offer NVIDIA under Catalog",
		);
		await click(this.nvidiaCatalog());
		await expectElementToBeVisible(
			this.catalogDialog(),
			"The NVIDIA model catalog dialog should open",
		);
		await expectElementToBeVisible(this.catalog(), "The NVIDIA catalog should show its content");
	}
}
