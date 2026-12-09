import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import {
	createSavedPainter,
	paintedSavedRanges,
} from "@kilo-desktop/ui/lib/reading/saved-highlights";

import { SavedToast } from "./saved-toast";
import { SelectionMenu } from "./selection-menu";

afterEach(cleanup);

const anchor = new DOMRect(200, 300, 120, 20);

describe("SelectionMenu", () => {
	it("offers Save and Copy above the selection, and Remove over saved text", async () => {
		const onSave = vi.fn();
		const onCopy = vi.fn();
		const view = render(
			<SelectionMenu
				anchor={anchor}
				mode="save"
				onSave={onSave}
				onRemove={() => {}}
				onCopy={onCopy}
				onDismiss={() => {}}
			/>,
		);
		const menu = page.getByRole("toolbar", { name: "Selection" });
		await expect.element(menu).toBeVisible();
		await expect
			.poll(() => menu.element().getBoundingClientRect().bottom)
			.toBeLessThanOrEqual(anchor.top);
		expect(Math.round(menu.element().getBoundingClientRect().height)).toBe(34);

		await page.getByRole("button", { name: "Save" }).click();
		await page.getByRole("button", { name: "Copy" }).click();
		expect(onSave).toHaveBeenCalledOnce();
		expect(onCopy).toHaveBeenCalledOnce();

		const onRemove = vi.fn();
		view.rerender(
			<SelectionMenu
				anchor={anchor}
				mode="remove"
				onSave={() => {}}
				onRemove={onRemove}
				onCopy={() => {}}
				onDismiss={() => {}}
			/>,
		);
		await page.getByRole("button", { name: "Remove" }).click();
		expect(onRemove).toHaveBeenCalledOnce();
	});

	it("goes below a selection at the top of the window, and dismisses on Escape or a press elsewhere", async () => {
		const onDismiss = vi.fn();
		render(
			<>
				<button type="button">elsewhere</button>
				<SelectionMenu
					anchor={new DOMRect(200, 2, 100, 18)}
					mode="save"
					onSave={() => {}}
					onRemove={() => {}}
					onCopy={() => {}}
					onDismiss={onDismiss}
				/>
			</>,
		);
		const menu = page.getByRole("toolbar", { name: "Selection" });
		await expect.poll(() => menu.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(20);

		await userEvent.keyboard("{Escape}");
		await page.getByRole("button", { name: "elsewhere" }).click();
		expect(onDismiss).toHaveBeenCalledTimes(2);
	});
});

describe("SavedToast", () => {
	it("shows the message with View and Undo, closing after either", async () => {
		const onView = vi.fn();
		const onUndo = vi.fn();
		const onClose = vi.fn();
		render(
			<SavedToast message="Added to Saved" onView={onView} onUndo={onUndo} onClose={onClose} />,
		);

		await expect.element(page.getByRole("status").getByText("Added to Saved")).toBeVisible();
		await page.getByRole("button", { name: "View" }).click();
		await page.getByRole("button", { name: "Undo" }).click();

		expect(onView).toHaveBeenCalledOnce();
		expect(onUndo).toHaveBeenCalledOnce();
		expect(onClose).toHaveBeenCalledTimes(2);
	});

	it("spaces View and Undo as far apart as the message is from View", async () => {
		render(
			<SavedToast
				message="Added to Saved"
				onView={() => {}}
				onUndo={() => {}}
				onClose={() => {}}
			/>,
		);
		const textBox = (element: Element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			return range.getBoundingClientRect();
		};
		const message = textBox(page.getByText("Added to Saved").element());
		const view = textBox(page.getByRole("button", { name: "View" }).element());
		const undo = textBox(page.getByRole("button", { name: "Undo" }).element());

		expect(Math.abs(undo.left - view.right - (view.left - message.right))).toBeLessThan(1);
	});

	it("offers a close button inside it, at its right, when dismissible", async () => {
		const onClose = vi.fn();
		render(
			<SavedToast message="Removed from Saved" onUndo={() => {}} onClose={onClose} dismissible />,
		);
		const toast = page.getByRole("status").element().getBoundingClientRect();
		const close = page.getByRole("button", { name: "Close" });
		const box = close.element().getBoundingClientRect();

		expect(box.right).toBeLessThanOrEqual(toast.right);
		expect(box.top).toBeGreaterThanOrEqual(toast.top);
		expect(box.left).toBeGreaterThan(
			page.getByRole("button", { name: "Undo" }).element().getBoundingClientRect().right - 1,
		);
		await close.click();
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("closes by itself, holding while the pointer moves over it", async () => {
		const onClose = vi.fn();
		render(<SavedToast message="Removed from Saved" onClose={onClose} durationMs={150} />);
		const toast = page.getByRole("status");

		await toast.hover();
		await expect.element(toast).toBeVisible();
		vi.useFakeTimers();
		vi.advanceTimersByTime(300);
		vi.useRealTimers();
		expect(onClose).not.toHaveBeenCalled();
		await page.elementLocator(document.body).hover({ position: { x: 1, y: 1 } });

		await expect.poll(() => onClose.mock.calls.length).toBe(1);
	});

	it("still closes when it appears under a pointer that isn't moving", async () => {
		const onClose = vi.fn();
		render(
			<SavedToast message="Added to Saved" onUndo={() => {}} onClose={onClose} durationMs={150} />,
		);
		const undo = page.getByRole("button", { name: "Undo" }).element();
		// What Chromium sends when the toast lands under a resting cursor: entering, no movement.
		undo.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
		undo.dispatchEvent(new PointerEvent("pointerenter"));
		undo.dispatchEvent(
			new PointerEvent("pointermove", { bubbles: true, movementX: 0, movementY: 0 }),
		);

		await expect.poll(() => onClose.mock.calls.length).toBe(1);
	});

	it("resumes the countdown where it stopped once the pointer leaves", async () => {
		const onClose = vi.fn();
		render(<SavedToast message="Added to Saved" onClose={onClose} durationMs={400} />);
		const toast = page.getByRole("status");
		await expect.element(toast).toBeVisible();
		const shown = performance.now();
		await expect.poll(() => performance.now() - shown, { interval: 20 }).toBeGreaterThan(280);

		await toast.hover();
		await page.elementLocator(document.body).hover({ position: { x: 1, y: 1 } });

		// About 100ms were left; starting over would take the full 400.
		await expect.poll(() => onClose.mock.calls.length, { timeout: 300, interval: 20 }).toBe(1);
	});

	it("closes only once, even when hovered after its countdown ran out", async () => {
		const onClose = vi.fn();
		render(<SavedToast message="Added to Saved" onClose={onClose} durationMs={50} />);
		const toast = page.getByRole("status");
		await expect.poll(() => onClose.mock.calls.length, { interval: 10 }).toBe(1);

		await page.elementLocator(document.body).hover({ position: { x: 1, y: 1 } });
		await toast.hover();
		await page.elementLocator(document.body).hover({ position: { x: 1, y: 1 } });
		const leftAt = performance.now();
		await expect.poll(() => performance.now() - leftAt, { interval: 20 }).toBeGreaterThan(100);

		expect(onClose).toHaveBeenCalledTimes(1);
	});
});

describe("saved highlights", () => {
	it("paints every painter's ranges under one highlight, and clears a painter's on dispose", () => {
		const text = document.createElement("p");
		text.textContent = "one two three";
		document.body.append(text);
		const range = (start: number, end: number) => {
			const value = document.createRange();
			value.setStart(text.firstChild!, start);
			value.setEnd(text.firstChild!, end);
			return value;
		};
		const first = createSavedPainter();
		const second = createSavedPainter();

		first.paint([range(0, 3)]);
		second.paint([range(4, 7)]);
		expect(paintedSavedRanges().map(String)).toEqual(["one", "two"]);
		expect(CSS.highlights.get("kilo-saved")?.size).toBe(2);

		first.dispose();
		second.paint([]);
		expect(paintedSavedRanges()).toEqual([]);
		expect(CSS.highlights.has("kilo-saved")).toBe(false);
		text.remove();
	});
});
