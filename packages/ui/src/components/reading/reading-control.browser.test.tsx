import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import {
	DEFAULT_READING_SETTINGS,
	normalizeReadingSettings,
	type ReadingSettings,
	type ReadingSettingsPatch,
} from "@kilo-desktop/ui/lib/reading/settings";
import type { ResolvedColorScheme } from "@kilo-desktop/ui/themes/theme-tokens";

import { ReadingControl, type ReadingSettingName } from "./reading-control";

function Harness({
	appMode = "dark",
	onChanged = () => {},
}: {
	appMode?: ResolvedColorScheme;
	onChanged?: (setting: ReadingSettingName, settings: ReadingSettings) => void;
}) {
	const [settings, setSettings] = useState(DEFAULT_READING_SETTINGS);
	const change = (patch: ReadingSettingsPatch, setting: ReadingSettingName) => {
		const next = normalizeReadingSettings({ ...settings, ...patch });
		setSettings(next);
		onChanged(setting, next);
	};
	return (
		<div style={{ padding: "24px 24px 0 320px", display: "flex", justifyContent: "flex-end" }}>
			<ReadingControl settings={settings} onChange={change} appMode={appMode} />
		</div>
	);
}

afterEach(cleanup);

describe("ReadingControl", () => {
	it("opens below its Aa button, defaulting background selection to the app's light/dark mode", async () => {
		render(<Harness appMode="dark" />);
		const trigger = page.getByTestId("reading-trigger");

		await trigger.click();

		const popover = page.getByTestId("reading-popover");
		await expect.element(popover).toBeVisible();
		await expect.element(trigger).toHaveAttribute("data-popup-open");
		await expect
			.element(page.getByRole("radio", { name: "Dark" }))
			.toHaveAttribute("aria-checked", "true");
		await expect
			.element(page.getByRole("radio", { name: "Light" }))
			.toHaveAttribute("aria-checked", "false");
		await expect
			.element(page.getByRole("radio", { name: "Sepia" }))
			.toHaveAttribute("aria-checked", "false");
		await expect.element(page.getByTestId("reading-dimming-switch")).not.toBeChecked();
		await expect
			.element(page.getByTestId("reading-font-sans"))
			.toHaveAttribute("aria-checked", "true");
		await expect.element(page.getByTestId("reading-size")).toHaveTextContent("16px");
		await expect
			.element(page.getByRole("radio", { name: "Narrow" }))
			.toHaveAttribute("aria-checked", "true");
		await expect.element(page.getByRole("radiogroup", { name: "Column width" })).toBeVisible();
		await expect.element(popover.getByText("Column width", { exact: true })).toBeVisible();

		await expect.poll(() => Math.round(popover.element().getBoundingClientRect().width)).toBe(304);
		const popoverBox = popover.element().getBoundingClientRect();
		const triggerBox = trigger.element().getBoundingClientRect();
		expect(popoverBox.top).toBeGreaterThanOrEqual(triggerBox.bottom - 1);
	});

	it("changes background (Light/Sepia/Dark), dimming switch, font (Sans/Serif), text size stepper, 3 line heights and 3 text widths", async () => {
		const changes: ReadingSettingName[] = [];
		render(<Harness onChanged={(setting) => changes.push(setting)} />);
		await page.getByTestId("reading-trigger").click();

		await page.getByRole("radio", { name: "Sepia" }).click();
		await page.getByTestId("reading-dimming-switch").click();
		await page.getByTestId("reading-font-serif").click();
		await page.getByTestId("reading-size-increase").click();
		await page.getByTestId("reading-size-increase").click();
		await page.getByRole("radio", { name: "Loose" }).click();
		await page.getByRole("radio", { name: "Wide" }).click();

		await expect
			.element(page.getByRole("radio", { name: "Sepia" }))
			.toHaveAttribute("aria-checked", "true");
		await expect.element(page.getByTestId("reading-dimming-switch")).toBeChecked();
		await expect
			.element(page.getByTestId("reading-font-serif"))
			.toHaveAttribute("aria-checked", "true");
		await expect.element(page.getByTestId("reading-size")).toHaveTextContent("18px");
		await expect
			.element(page.getByRole("radio", { name: "Loose" }))
			.toHaveAttribute("aria-checked", "true");
		await expect
			.element(page.getByRole("radio", { name: "Wide" }))
			.toHaveAttribute("aria-checked", "true");
		expect(changes).toEqual([
			"background",
			"dimming",
			"font",
			"text-size",
			"text-size",
			"line-spacing",
			"column-width",
		]);
	});

	it("disables the text size stepper buttons at the minimum (14px) and maximum (26px)", async () => {
		render(<Harness />);
		await page.getByTestId("reading-trigger").click();

		await page.getByTestId("reading-size-decrease").click();
		await page.getByTestId("reading-size-decrease").click();
		await expect.element(page.getByTestId("reading-size")).toHaveTextContent("14px");
		await expect.element(page.getByTestId("reading-size-decrease")).toBeDisabled();

		for (let i = 0; i < 12; i += 1) {
			await page.getByTestId("reading-size-increase").click();
		}
		await expect.element(page.getByTestId("reading-size")).toHaveTextContent("26px");
		await expect.element(page.getByTestId("reading-size-increase")).toBeDisabled();
	});
});
