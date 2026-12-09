import {
	click,
	expectElementToBeHidden,
	expectElementToBeVisible,
	expectElementToContainText,
	expectElementToHaveAttribute,
	getLocatorByTestId,
} from "@anaconda/playwright-utils";

/** The Domain Map in the shell's right sidebar (kilo.domain-map). */
export class DomainMapPage {
	private readonly railIcon = () =>
		getLocatorByTestId("right-sidebar-panel-kilo.domain-map/domain-map");
	private readonly panel = () => getLocatorByTestId("domain-map-panel");
	private readonly closeButton = () => getLocatorByTestId("right-sidebar-close");
	private readonly settingsSection = () => getLocatorByTestId("settings-section-domain-map");
	private readonly visibleToggle = () => getLocatorByTestId("domain-map-visible-toggle");

	/** Verifies the right-sidebar icon is not shown until opted into in Settings. */
	async verifyIconHidden(): Promise<void> {
		await expectElementToBeHidden(
			this.railIcon(),
			"The Domain Map icon should stay hidden from the right sidebar by default",
		);
	}

	/** Toggles the Domain Map from Settings → Developer → Domain Map. */
	async setEnabledInSettings(enabled: boolean): Promise<void> {
		await click(this.settingsSection());
		await expectElementToBeVisible(
			this.visibleToggle(),
			"Settings → Developer → Domain Map should offer the visibility switch",
		);
		const target = String(enabled);
		const current = await this.visibleToggle().getAttribute("aria-checked");
		if (current !== target) await click(this.visibleToggle());
		await expectElementToHaveAttribute(this.visibleToggle(), "aria-checked", target, {
			message: `The Domain Map toggle should be ${enabled ? "on" : "off"}`,
		});
	}

	/** Opens the Domain Map from its icon in the right sidebar's rail. */
	async open(): Promise<void> {
		await click(this.railIcon());
		await expectElementToBeVisible(this.panel(), "The Domain Map should show in the right sidebar");
	}

	/** Closes the right-sidebar panel if it is open so it does not crowd Settings. */
	async closeIfOpen(): Promise<void> {
		if (!(await this.closeButton().isVisible())) return;
		await click(this.closeButton());
		await expectElementToBeHidden(this.panel(), "The Domain Map panel should close");
	}

	/** The packaged app has WebGL 2, so the map draws rather than falling back. */
	async verifyMapDrawn(): Promise<void> {
		await expectElementToBeVisible(
			getLocatorByTestId("domain-map-canvas"),
			"The Domain Map should draw its 3D view",
		);
		await expectElementToContainText(getLocatorByTestId("domain-map-counts"), "domain objects", {
			message: "The Domain Map should count the domain objects",
		});
	}
}
