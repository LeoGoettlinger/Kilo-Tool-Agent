import { test } from "../../fixtures/environments-unavailable.js";
import { environmentsData } from "../../testdata/environments.js";
import { CONDA_ENVIRONMENTS_SECTION } from "../../testdata/settings.js";

test.describe("Conda Environments without a bridge", () => {
	test("verify the page states that Conda Environments is unavailable", async ({
		appShellPage,
		settingsPage,
		environmentsPage,
	}) => {
		await appShellPage.verifyShellIsLoaded();
		await appShellPage.openSettings();
		await settingsPage.verifySectionListed(
			CONDA_ENVIRONMENTS_SECTION,
			environmentsData.flagMissingMessage,
		);
		await settingsPage.openSection(CONDA_ENVIRONMENTS_SECTION);
		await environmentsPage.verifyUnavailable();
	});
});
