import { test } from "../../fixtures/domain-map.js";

test.describe("Domain Map @smoke", () => {
	test("stays hidden until enabled in Settings → Developer, then draws in the right sidebar", async ({
		appShellPage,
		domainMapPage,
	}) => {
		await appShellPage.verifyShellIsLoaded();
		await domainMapPage.verifyIconHidden();

		await appShellPage.openSettings();
		await domainMapPage.setEnabledInSettings(true);
		try {
			await appShellPage.leaveSettings();
			await domainMapPage.open();
			await domainMapPage.verifyMapDrawn();
		} finally {
			await domainMapPage.closeIfOpen();
			await appShellPage.openSettingsIfClosed();
			await domainMapPage.setEnabledInSettings(false);
			await appShellPage.leaveSettings();
		}
		await domainMapPage.verifyIconHidden();
	});
});
