import { test } from "../../fixtures/environments.js";
import { environmentsData } from "../../testdata/environments.js";
import { CONDA_ENVIRONMENTS_SECTION } from "../../testdata/settings.js";

/**
 * The Create environment popup's UI against the real conda bridge: the location
 * comes from `conda.info` and Create is gated by main's prefix check, which reads
 * the sandbox's filesystem. No environment is created, so the junk name the
 * spec accepts stays free.
 */
test.describe("Conda Environments create popup", () => {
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
		await environmentsPage.dismissCreateDialogIfOpen();
		await settingsPage.returnToAppIfOpen();
	});

	test("verify the create dialog opens with a location filled from conda", async ({
		environmentsPage,
	}) => {
		await environmentsPage.openCreateDialog();
	});

	test("verify the sandbox directory is listed in the location picker", async ({
		environmentsPage,
	}) => {
		await environmentsPage.openCreateDialog();
		await environmentsPage.verifySandboxLocationIsOffered();
	});

	test("verify the seeded environment name is rejected", async ({ environmentsPage }) => {
		await environmentsPage.openCreateDialog();
		await environmentsPage.verifySeededNameIsRejected();
	});

	test("verify conda's reserved environment name is rejected", async ({ environmentsPage }) => {
		await environmentsPage.openCreateDialog();
		await environmentsPage.verifyReservedNameIsRejected();
	});

	test("verify Create is enabled for an available environment name", async ({
		environmentsPage,
	}) => {
		await environmentsPage.openCreateDialog();
		await environmentsPage.verifyFreeNameIsCreatable();
	});

	test("verify a new environment is created and listed on the page", async ({
		environmentsPage,
	}) => {
		await environmentsPage.openCreateDialog();
		await environmentsPage.createEnvironment(environmentsData.createdEnvName);
		await environmentsPage.cancelCreateDialog();
		await environmentsPage.verifyEnvironmentListed(environmentsData.createdEnvName);
	});
});
