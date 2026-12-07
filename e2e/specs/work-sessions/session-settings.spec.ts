import { test } from "../../fixtures/work-sessions.js";

test.describe("Cleanup settings @smoke", () => {
	test("shows the Sessions and Worktrees sections with their defaults and toggles their rules", async ({
		appShellPage,
		sessionSettingsPage,
	}) => {
		await appShellPage.verifyShellIsLoaded();
		await appShellPage.openSettings();
		await sessionSettingsPage.open();
		await sessionSettingsPage.verifyDefaults();

		await sessionSettingsPage.setInactiveAction("archive");
		await sessionSettingsPage.setInactiveAction("delete");
		await sessionSettingsPage.setInactiveAction("off");
		await sessionSettingsPage.setDeleteInactiveWorktrees(true);
		await sessionSettingsPage.setDeleteInactiveWorktrees(false);
		await sessionSettingsPage.setDeleteArchivedWorktrees(true);
		await sessionSettingsPage.setDeleteArchivedWorktrees(false);

		await appShellPage.leaveSettings();
		await appShellPage.verifyShellIsLoaded();
	});
});
