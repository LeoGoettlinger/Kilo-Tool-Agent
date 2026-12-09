import { test } from "../../fixtures/environments.js";
import { environmentsData } from "../../testdata/environments.js";
import { CONDA_ENVIRONMENTS_SECTION } from "../../testdata/settings.js";

const { nameAscending, nameDescending, locationAscending } = environmentsData.sortExpectations;
const { sortEnvNamePattern } = environmentsData;
const { ascending, descending, location } = environmentsData.sortLabels;

test.describe("Conda Environments sorting", () => {
	test.beforeEach(async ({ appShellPage, settingsPage, environmentsPage }) => {
		await appShellPage.verifyShellIsLoaded();
		await appShellPage.openSettings();
		await settingsPage.verifySectionListed(
			CONDA_ENVIRONMENTS_SECTION,
			environmentsData.flagMissingMessage,
		);
		await settingsPage.openSection(CONDA_ENVIRONMENTS_SECTION);
		await environmentsPage.waitForEnvironmentsLoaded();
		await settingsPage.verifySectionOpened(CONDA_ENVIRONMENTS_SECTION);
	});

	test.afterEach(async ({ environmentsPage, settingsPage }) => {
		await environmentsPage.dismissSortMenuIfOpen();
		await settingsPage.returnToAppIfOpen();
	});

	test("verify environments sort by name in both directions, including an all-caps name", async ({
		environmentsPage,
	}) => {
		await environmentsPage.verifyEnvironmentOrder(nameAscending, sortEnvNamePattern);
		await environmentsPage.setEnvironmentSortOrder(descending);
		await environmentsPage.verifyEnvironmentOrder(nameDescending, sortEnvNamePattern);
	});

	test("verify environments sort by location", async ({ environmentsPage }) => {
		await environmentsPage.setEnvironmentSortOrder(ascending);
		await environmentsPage.sortEnvironmentsBy(location);
		await environmentsPage.verifyEnvironmentOrder(locationAscending, sortEnvNamePattern);
	});
});
