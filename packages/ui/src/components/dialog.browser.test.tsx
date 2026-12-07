import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "./alert-dialog.js";
import { Button } from "./button.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog.js";

afterEach(cleanup);

function NestedDialogFixture() {
	const [childOpen, setChildOpen] = useState(false);
	const [alertOpen, setAlertOpen] = useState(false);

	return (
		<Dialog open>
			<DialogContent data-qa-id="parent-dialog">
				<DialogHeader>
					<DialogTitle>Parent modal</DialogTitle>
				</DialogHeader>
				<Button type="button" onClick={() => setChildOpen(true)} data-qa-id="open-child">
					Open child
				</Button>
				<Button type="button" onClick={() => setAlertOpen(true)} data-qa-id="open-alert">
					Open alert
				</Button>

				<Dialog open={childOpen} onOpenChange={setChildOpen}>
					<DialogContent data-qa-id="child-dialog">
						<DialogHeader>
							<DialogTitle>Child modal</DialogTitle>
						</DialogHeader>
					</DialogContent>
				</Dialog>

				<AlertDialog open={alertOpen} onOpenChange={setAlertOpen}>
					<AlertDialogContent data-qa-id="child-alert">
						<AlertDialogHeader>
							<AlertDialogTitle>Confirm action</AlertDialogTitle>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel>Cancel</AlertDialogCancel>
							<AlertDialogAction>Confirm</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			</DialogContent>
		</Dialog>
	);
}

describe("nested dialogs", () => {
	it("renders a backdrop scrim and marks the parent when a nested Dialog opens", async () => {
		const { baseElement } = render(<NestedDialogFixture />);
		const screen = page.elementLocator(baseElement);

		await expect.element(screen.getByTestId("parent-dialog")).toBeVisible();
		expect(document.querySelectorAll('[data-slot="dialog-overlay"]')).toHaveLength(1);
		expect(screen.getByTestId("parent-dialog").element()).not.toHaveAttribute(
			"data-nested-dialog-open",
		);

		await screen.getByTestId("open-child").click();

		await expect.element(screen.getByTestId("child-dialog")).toBeVisible();
		await expect
			.poll(() => document.querySelectorAll('[data-slot="dialog-overlay"]').length)
			.toBe(2);
		await expect
			.element(screen.getByTestId("parent-dialog"))
			.toHaveAttribute("data-nested-dialog-open");

		const overlays = document.querySelectorAll<HTMLElement>('[data-slot="dialog-overlay"]');
		await page.elementLocator(overlays[1]!).click({ position: { x: 4, y: 4 } });

		await expect.element(screen.getByTestId("child-dialog")).not.toBeInTheDocument();
		await expect.element(screen.getByTestId("parent-dialog")).toBeVisible();
		await expect
			.element(screen.getByTestId("parent-dialog"))
			.not.toHaveAttribute("data-nested-dialog-open");
	});

	it("renders a backdrop scrim and marks the parent when a nested AlertDialog opens", async () => {
		const { baseElement } = render(<NestedDialogFixture />);
		const screen = page.elementLocator(baseElement);

		await screen.getByTestId("open-alert").click();

		await expect.element(screen.getByTestId("child-alert")).toBeVisible();
		await expect
			.poll(() => document.querySelectorAll('[data-slot="alert-dialog-overlay"]').length)
			.toBe(1);
		await expect
			.element(screen.getByTestId("parent-dialog"))
			.toHaveAttribute("data-nested-dialog-open");
		await expect.element(screen.getByTestId("parent-dialog")).toHaveAttribute("data-modal-behind");
	});

	it("marks #root and lower sibling dialogs with data-modal-behind while stacked", async () => {
		function SiblingDialogsFixture() {
			const [secondOpen, setSecondOpen] = useState(false);
			return (
				<div id="root">
					<Dialog open>
						<DialogContent data-qa-id="first-dialog">
							<DialogHeader>
								<DialogTitle>First</DialogTitle>
							</DialogHeader>
							<Button type="button" onClick={() => setSecondOpen(true)} data-qa-id="open-second">
								Open second
							</Button>
						</DialogContent>
					</Dialog>
					<Dialog open={secondOpen} onOpenChange={setSecondOpen}>
						<DialogContent data-qa-id="second-dialog">
							<DialogHeader>
								<DialogTitle>Second</DialogTitle>
							</DialogHeader>
							<Button type="button" onClick={() => setSecondOpen(false)} data-qa-id="close-second">
								Close second
							</Button>
						</DialogContent>
					</Dialog>
				</div>
			);
		}

		const { baseElement } = render(<SiblingDialogsFixture />);
		const screen = page.elementLocator(baseElement);
		const root = document.getElementById("root")!;

		await expect.element(screen.getByTestId("first-dialog")).toBeVisible();
		await expect.poll(() => root.hasAttribute("data-modal-behind")).toBe(true);
		expect(screen.getByTestId("first-dialog").element()).not.toHaveAttribute("data-modal-behind");

		await screen.getByTestId("open-second").click();
		await expect.element(screen.getByTestId("second-dialog")).toBeVisible();
		await expect.element(screen.getByTestId("first-dialog")).toHaveAttribute("data-modal-behind");
		expect(screen.getByTestId("second-dialog").element()).not.toHaveAttribute("data-modal-behind");

		await screen.getByTestId("close-second").click();
		await expect.element(screen.getByTestId("second-dialog")).not.toBeInTheDocument();
		await expect
			.element(screen.getByTestId("first-dialog"))
			.not.toHaveAttribute("data-modal-behind");
		expect(root.hasAttribute("data-modal-behind")).toBe(true);
	});
});
