import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import type { PaneProps } from "../../contracts";
import { pane, paneKindPlugin, panesOf, renderWorkSessions, workSession } from "../../testing";

/** A pane with state a remount would lose. */
function CounterPane({ workSessionId }: PaneProps) {
	const [count, setCount] = useState(0);
	const [mounted] = useState(() => crypto.randomUUID());
	return (
		<button
			type="button"
			data-qa-id={`counter-${workSessionId}`}
			data-mount={mounted}
			onClick={() => setCount(count + 1)}
		>
			{workSessionId} {count}
		</button>
	);
}

const counter = paneKindPlugin("acme.counter", [
	{ id: "counter", metadata: { title: "Counter" }, component: CounterPane },
]);

async function renderTwoSessions() {
	const rendered = await renderWorkSessions({
		workSessions: [workSession("a"), workSession("b")],
		panes: {
			a: panesOf([pane("pa", "acme.counter/counter")]),
			b: panesOf([pane("pb", "acme.counter/counter")]),
		},
		open: "a",
		guests: [counter],
	});
	await expect.element(page.getByTestId("counter-a")).toBeVisible();
	return rendered;
}

describe("kept work sessions", () => {
	it("shows a work session changed back to as it was left, without building its panes again", async () => {
		const { window } = await renderTwoSessions();
		await page.getByTestId("counter-a").click();
		await page.getByTestId("counter-a").click();
		const mount = page.getByTestId("counter-a").element().getAttribute("data-mount");

		await window().methods.openWorkSession({ workSessionId: "b" });
		await expect.element(page.getByTestId("counter-b")).toBeVisible();
		// Hidden: out of the page, or there but not shown.
		await expect
			.poll(
				() =>
					document.querySelector<HTMLElement>('[data-qa-id="counter-a"]')?.checkVisibility() ??
					false,
			)
			.toBe(false);
		await window().methods.openWorkSession({ workSessionId: "a" });

		await expect.element(page.getByTestId("counter-a")).toHaveTextContent("a 2");
		expect(page.getByTestId("counter-a").element().getAttribute("data-mount")).toBe(mount);
	});

	it("keeps iframe documents alive across repeated switches between sessions", async () => {
		const loaded = { a: vi.fn(), b: vi.fn() };
		function FramePane({ workSessionId }: PaneProps) {
			return (
				<iframe
					data-qa-id={`frame-${workSessionId}`}
					title={`Frame ${workSessionId}`}
					srcDoc='<input aria-label="Note" value="Initial">'
					onLoad={loaded[workSessionId as keyof typeof loaded]}
				/>
			);
		}
		const framed = paneKindPlugin("acme.frame", [
			{ id: "frame", metadata: { title: "Frame" }, component: FramePane },
		]);
		const { window } = await renderWorkSessions({
			workSessions: [workSession("a"), workSession("b")],
			panes: {
				a: panesOf([pane("pa", "acme.frame/frame")]),
				b: panesOf([pane("pb", "acme.frame/frame")]),
			},
			open: "a",
			guests: [framed],
		});

		await expect.element(page.getByTestId("frame-a")).toBeVisible();
		await vi.waitFor(() => expect(loaded.a).toHaveBeenCalledTimes(1));
		const frameA = document.querySelector<HTMLIFrameElement>('[data-qa-id="frame-a"]')!;
		const docA = frameA.contentDocument!;
		docA.querySelector("input")!.value = "Keep A";

		await window().methods.openWorkSession({ workSessionId: "b" });
		await expect.element(page.getByTestId("frame-b")).toBeVisible();
		await vi.waitFor(() => expect(loaded.b).toHaveBeenCalledTimes(1));
		const frameB = document.querySelector<HTMLIFrameElement>('[data-qa-id="frame-b"]')!;
		const docB = frameB.contentDocument!;
		docB.querySelector("input")!.value = "Keep B";
		expect(frameA.isConnected).toBe(true);

		// Switching back to A previously moved B in the DOM, reloading B's iframe while hidden.
		await window().methods.openWorkSession({ workSessionId: "a" });
		await expect.element(page.getByTestId("frame-a")).toBeVisible();
		expect(document.querySelector('[data-qa-id="frame-a"]')).toBe(frameA);
		expect(frameA.contentDocument).toBe(docA);
		expect(docA.querySelector("input")).toHaveValue("Keep A");
		expect(loaded.a).toHaveBeenCalledTimes(1);

		await window().methods.openWorkSession({ workSessionId: "b" });
		await expect.element(page.getByTestId("frame-b")).toBeVisible();
		expect(document.querySelector('[data-qa-id="frame-b"]')).toBe(frameB);
		expect(frameB.contentDocument).toBe(docB);
		expect(docB.querySelector("input")).toHaveValue("Keep B");
		expect(loaded.b).toHaveBeenCalledTimes(1);
	});

	it("evicts the least-recently-used session without reloading the surviving frames", async () => {
		const loaded = { a: vi.fn(), b: vi.fn(), c: vi.fn(), d: vi.fn() };
		function FramePane({ workSessionId }: PaneProps) {
			return (
				<iframe
					data-qa-id={`frame-${workSessionId}`}
					title={`Frame ${workSessionId}`}
					srcDoc='<input aria-label="Note" value="Initial">'
					onLoad={loaded[workSessionId as keyof typeof loaded]}
				/>
			);
		}
		const framed = paneKindPlugin("acme.frame", [
			{ id: "frame", metadata: { title: "Frame" }, component: FramePane },
		]);
		const { window } = await renderWorkSessions({
			workSessions: [workSession("a"), workSession("b"), workSession("c"), workSession("d")],
			panes: {
				a: panesOf([pane("pa", "acme.frame/frame")]),
				b: panesOf([pane("pb", "acme.frame/frame")]),
				c: panesOf([pane("pc", "acme.frame/frame")]),
				d: panesOf([pane("pd", "acme.frame/frame")]),
			},
			open: "a",
			guests: [framed],
		});

		await expect.element(page.getByTestId("frame-a")).toBeVisible();
		await vi.waitFor(() => expect(loaded.a).toHaveBeenCalledTimes(1));
		const docA =
			document.querySelector<HTMLIFrameElement>('[data-qa-id="frame-a"]')!.contentDocument!;
		docA.querySelector("input")!.value = "A alive";

		await window().methods.openWorkSession({ workSessionId: "b" });
		await expect.element(page.getByTestId("frame-b")).toBeVisible();
		await vi.waitFor(() => expect(loaded.b).toHaveBeenCalledTimes(1));

		await window().methods.openWorkSession({ workSessionId: "c" });
		await expect.element(page.getByTestId("frame-c")).toBeVisible();
		await vi.waitFor(() => expect(loaded.c).toHaveBeenCalledTimes(1));
		const docC =
			document.querySelector<HTMLIFrameElement>('[data-qa-id="frame-c"]')!.contentDocument!;
		docC.querySelector("input")!.value = "C alive";

		// Revisit A so B is the least-recently-used session when D opens.
		await window().methods.openWorkSession({ workSessionId: "a" });
		await expect.element(page.getByTestId("frame-a")).toBeVisible();

		await window().methods.openWorkSession({ workSessionId: "d" });
		await expect.element(page.getByTestId("frame-d")).toBeVisible();
		await vi.waitFor(() => expect(loaded.d).toHaveBeenCalledTimes(1));

		expect(document.querySelector('[data-qa-id="frame-b"]')).toBeNull();
		expect(
			document.querySelector<HTMLIFrameElement>('[data-qa-id="frame-a"]')!.contentDocument,
		).toBe(docA);
		expect(
			document.querySelector<HTMLIFrameElement>('[data-qa-id="frame-c"]')!.contentDocument,
		).toBe(docC);
		expect(loaded.a).toHaveBeenCalledTimes(1);
		expect(loaded.c).toHaveBeenCalledTimes(1);
	});

	it("lets a closed work session go", async () => {
		const { window } = await renderTwoSessions();

		await window().methods.closeWorkSession(undefined);

		await expect.element(page.getByTestId("session-workbench")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("counter-a")).not.toBeInTheDocument();
	});
});
