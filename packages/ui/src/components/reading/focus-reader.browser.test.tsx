import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { readingBackgroundStyle } from "@kilo-desktop/ui/lib/reading/reading-theme";
import {
	DEFAULT_READING_SETTINGS,
	READING_DIMMING_PERCENT,
	type FocusMovesWith,
	type ReadingBackground,
} from "@kilo-desktop/ui/lib/reading/settings";
import { READING_SERIF_FONT, readingTypography } from "@kilo-desktop/ui/lib/reading/typography";

import { useFocusLayer } from "./focus-context";
import { FocusReader, type FocusExitRequest, type FocusVisitSummary } from "./focus-reader";
import { ReadingControl } from "./reading-control";

const PARAGRAPHS = Array.from({ length: 8 }, (_, index) => `Paragraph ${index + 1}.`);

function Reader({
	initialBlock = 0,
	movesWith = "scroll",
	dimming = READING_DIMMING_PERCENT,
	paragraphs = PARAGRAPHS,
	onExit = () => {},
	onVisitEnd,
	background = "dark",
}: {
	initialBlock?: number;
	movesWith?: FocusMovesWith;
	dimming?: number;
	paragraphs?: readonly string[];
	onExit?: (request: FocusExitRequest) => void;
	onVisitEnd?: (summary: FocusVisitSummary) => void;
	background?: ReadingBackground;
}) {
	const theme = readingBackgroundStyle(background);
	return (
		<div style={{ position: "fixed", inset: 0 }}>
			<FocusReader
				theme={theme}
				scheme={theme.scheme}
				typography={readingTypography("focus", DEFAULT_READING_SETTINGS)}
				dimming={dimming}
				movesWith={movesWith}
				initialBlock={initialBlock}
				onExit={onExit}
				{...(onVisitEnd ? { onVisitEnd } : {})}
			>
				<div className="aui-md">
					{paragraphs.map((text) => (
						<p key={text}>{text}</p>
					))}
				</div>
			</FocusReader>
		</div>
	);
}

const opacity = (text: string) => page.getByText(text).element() as HTMLElement;

afterEach(() => {
	vi.useRealTimers();
	cleanup();
});

describe("FocusReader", () => {
	it("shows the focused block at full colour and fades the rest at 75% dimming", async () => {
		render(<Reader initialBlock={3} />);

		await expect.element(page.getByText("Paragraph 4.")).toBeVisible();
		await expect.poll(() => opacity("Paragraph 4.").style.opacity).toBe("");
		expect(Number.parseFloat(opacity("Paragraph 3.").style.opacity)).toBeLessThan(0.3);
		expect(Number.parseFloat(opacity("Paragraph 6.").style.opacity)).toBeLessThan(
			Number.parseFloat(opacity("Paragraph 3.").style.opacity),
		);
		await expect
			.element(page.getByTestId("focus-hint"))
			.toHaveTextContent("↑ ↓ to move between paragraphs · Esc to exit");
	});

	it("leaves all paragraphs at full colour when dimming is off (0)", async () => {
		render(<Reader initialBlock={2} dimming={0} />);

		await expect.element(page.getByText("Paragraph 1.")).toBeVisible();
		expect(opacity("Paragraph 1.").style.opacity).toBe("");
		expect(opacity("Paragraph 3.").style.opacity).toBe("");
		expect(opacity("Paragraph 5.").style.opacity).toBe("");
	});

	it("moves between blocks with ↑ ↓ and stops at the ends", async () => {
		render(<Reader initialBlock={0} movesWith="keys" />);
		await expect.poll(() => opacity("Paragraph 1.").style.opacity).toBe("");

		await userEvent.keyboard("{ArrowUp}");
		await userEvent.keyboard("{ArrowDown}");
		await userEvent.keyboard("{ArrowDown}");

		await expect.poll(() => opacity("Paragraph 3.").style.opacity).toBe("");
		expect(opacity("Paragraph 1.").style.opacity).not.toBe("");
	});

	it("leaves Shift+↑ ↓ to extend a text selection", async () => {
		render(<Reader initialBlock={0} movesWith="keys" />);
		await expect.poll(() => opacity("Paragraph 1.").style.opacity).toBe("");
		const keydown = new KeyboardEvent("keydown", {
			key: "ArrowDown",
			shiftKey: true,
			bubbles: true,
			cancelable: true,
		});

		window.dispatchEvent(keydown);

		expect(keydown.defaultPrevented).toBe(false);
		expect(opacity("Paragraph 1.").style.opacity).toBe("");
	});

	it("applies the Sepia background, Serif font and Wide column width while keeping code monospace", async () => {
		const theme = readingBackgroundStyle("sepia");
		const settings = {
			...DEFAULT_READING_SETTINGS,
			background: "sepia" as const,
			font: "serif" as const,
			columnWidth: 2 as const,
		};
		render(
			<div style={{ position: "fixed", inset: 0 }}>
				<FocusReader
					theme={theme}
					scheme={theme.scheme}
					typography={readingTypography("focus", settings)}
					dimming={0}
					initialBlock={0}
					onExit={() => {}}
				>
					<div className="aui-md">
						<p>Editorial prose.</p>
						<pre>
							<code>const x = 1;</code>
						</pre>
					</div>
				</FocusReader>
			</div>,
		);
		const root = page.getByTestId("focus-reader").element() as HTMLElement;
		const column = root.querySelector<HTMLElement>(".focus-reader-column")!;

		await expect.poll(() => getComputedStyle(root).backgroundColor).toBe("rgb(245, 238, 220)");
		expect(getComputedStyle(root).color).toBe("rgb(47, 39, 30)");
		expect(root.dataset.theme).toBe("light");
		expect(column.getAttribute("style")).toContain(READING_SERIF_FONT);
		expect(column.style.maxWidth).toBe("1188px");
	});

	it("exits on Esc and from the Exit reading pill", async () => {
		const exits: FocusExitRequest[] = [];
		render(<Reader onExit={(request) => exits.push(request)} />);
		await expect.element(page.getByTestId("focus-exit")).toHaveAccessibleName("Exit reading");

		await userEvent.keyboard("{Escape}");
		await page.getByTestId("focus-exit").click();

		expect(exits).toEqual(["escape", "exit-button"]);
	});

	it("keeps focus on the same block when content grows, and reports the visit at the end", async () => {
		const summaries: FocusVisitSummary[] = [];
		function Growing() {
			const [paragraphs, setParagraphs] = useState(PARAGRAPHS.slice(0, 3));
			return (
				<>
					<button
						type="button"
						style={{ position: "fixed", top: 0, left: 0, zIndex: 100 }}
						onClick={() => setParagraphs((list) => ["Intro.", ...list, "More."])}
					>
						grow
					</button>
					<Reader
						paragraphs={paragraphs}
						initialBlock={1}
						movesWith="keys"
						onVisitEnd={(s) => summaries.push(s)}
					/>
				</>
			);
		}
		const view = render(<Growing />);
		await expect.poll(() => opacity("Paragraph 2.").style.opacity).toBe("");

		await page.getByRole("button", { name: "grow" }).click();

		await expect.element(page.getByText("More.")).toBeInTheDocument();
		await expect.poll(() => opacity("Intro.").style.opacity).not.toBe("");
		expect(opacity("Paragraph 2.").style.opacity).toBe("");
		await userEvent.keyboard("{ArrowDown}");
		view.unmount();

		expect(summaries).toHaveLength(1);
		expect(summaries[0]).toMatchObject({ blockCount: 5, movesByKeys: 1, blocksVisited: 2 });
	});

	it("restyles only what changed when streamed content arrives", async () => {
		render(<Reader initialBlock={1} />);
		await expect.poll(() => opacity("Paragraph 2.").style.opacity).toBe("");
		const restyled = new Set<string>();
		const watcher = new MutationObserver((records) => {
			for (const record of records) restyled.add((record.target as Element).textContent ?? "");
		});
		const column = page.getByText("Paragraph 1.").element().parentElement!;
		watcher.observe(column, {
			subtree: true,
			attributes: true,
			attributeFilter: ["style", "data-focus-distance"],
		});

		page.getByText("Paragraph 3.").element().append(" more");
		const added = document.createElement("p");
		added.textContent = "Paragraph 9.";
		column.append(added);
		await expect.poll(() => added.dataset.focusDistance).toBe("7");

		watcher.disconnect();
		expect([...restyled]).toEqual(["Paragraph 9."]);
		expect(opacity("Paragraph 3. more").style.opacity).not.toBe("");
	});

	it("follows the column's middle while scrolling", async () => {
		render(<Reader initialBlock={0} movesWith="scroll" />);
		await expect.poll(() => opacity("Paragraph 1.").style.opacity).toBe("");
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.now() + 1_000);
		const scroller = page.getByTestId("focus-reader-scroller").element();
		const target = page.getByText("Paragraph 6.").element().getBoundingClientRect();
		const box = scroller.getBoundingClientRect();
		scroller.scrollTop += (target.top + target.bottom) / 2 - (box.top + box.height / 2);

		await expect.poll(() => opacity("Paragraph 6.").style.opacity).toBe("");
		vi.useRealTimers();
	});

	it("renders the Aa button in the top-right beside Exit reading, opening its popover below in the app's theme", async () => {
		const settings = { ...DEFAULT_READING_SETTINGS, textSizeStep: 4 };
		const theme = readingBackgroundStyle("sepia");
		render(
			<div style={{ position: "fixed", inset: 0 }}>
				<FocusReader
					theme={theme}
					scheme={theme.scheme}
					typography={readingTypography("focus", settings)}
					dimming={0}
					initialBlock={0}
					onExit={() => {}}
					control={<ReadingControl settings={settings} onChange={() => {}} appMode="dark" />}
				>
					<div className="aui-md">
						<p>Read me.</p>
					</div>
				</FocusReader>
			</div>,
		);
		const app = getComputedStyle(document.documentElement);
		const textSize = (element: Element) =>
			getComputedStyle(element).getPropertyValue("--app-ui-text-size");

		const triggerBox = page.getByTestId("reading-trigger").element().getBoundingClientRect();
		const exitBox = page.getByTestId("focus-exit").element().getBoundingClientRect();
		expect(triggerBox.right).toBeLessThan(exitBox.left + 1);
		expect(
			Math.abs((triggerBox.top + triggerBox.bottom) / 2 - (exitBox.top + exitBox.bottom) / 2),
		).toBeLessThan(2);

		expect(textSize(page.getByText("Read me.").element())).toBe("20px");
		expect(textSize(page.getByTestId("focus-exit").element())).toBe(
			app.getPropertyValue("--app-ui-text-size"),
		);

		await page.getByTestId("reading-trigger").click();
		const popover = page.getByTestId("reading-popover").element();
		await expect.element(popover).toBeVisible();
		expect(page.getByTestId("focus-reader").element().contains(popover)).toBe(false);
		expect(popover.getBoundingClientRect().top).toBeGreaterThanOrEqual(triggerBox.bottom - 1);
		expect(getComputedStyle(popover).backdropFilter).toBe("none");
		expect(getComputedStyle(popover).getPropertyValue("--popover")).toBe(
			app.getPropertyValue("--popover"),
		);
		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("reading-popover")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("focus-reader")).toBeInTheDocument();
	});

	it("closes the delete confirmation dialog, then the Aa menu, then Reading Mode, one Escape at a time", async () => {
		const exits: FocusExitRequest[] = [];
		const done = async () => {};
		const theme = readingBackgroundStyle("dark");
		render(
			<div style={{ position: "fixed", inset: 0 }}>
				<FocusReader
					theme={theme}
					scheme={theme.scheme}
					typography={readingTypography("focus", DEFAULT_READING_SETTINGS)}
					dimming={0}
					initialBlock={0}
					onExit={(request) => exits.push(request)}
					control={
						<ReadingControl
							settings={{ ...DEFAULT_READING_SETTINGS, background: "dark" }}
							onChange={() => {}}
							appMode="dark"
							presets={{
								state: {
									presets: [
										{
											id: "a",
											name: "Late night",
											settings: { ...DEFAULT_READING_SETTINGS, background: "dark" },
											updatedAt: 1,
										},
									],
									activeId: "a",
								},
								unsaved: false,
								apply: done,
								save: done,
								update: done,
								rename: done,
								remove: done,
								reportFailure: () => {},
							}}
						/>
					}
				>
					<div className="aui-md">
						<p>Read me.</p>
					</div>
				</FocusReader>
			</div>,
		);
		await page.getByTestId("reading-trigger").click();
		await page.getByTestId("reading-presets-trigger").click();
		await page.getByTestId("reading-preset-delete-a").click();
		const dialog = page.getByTestId("reading-preset-delete-dialog");
		await expect.element(dialog).toBeVisible();
		expect(page.getByTestId("focus-reader").element().contains(dialog.element())).toBe(false);

		await userEvent.keyboard("{Escape}");
		await expect.element(dialog).not.toBeInTheDocument();
		await expect.element(page.getByTestId("reading-popover")).toBeVisible();
		expect(exits).toEqual([]);

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("reading-popover")).not.toBeInTheDocument();
		expect(exits).toEqual([]);

		await userEvent.keyboard("{Escape}");
		expect(exits).toEqual(["escape"]);
	});

	it("leaves Escape to an open layer, counts typing and find attempts, and remembers copies", async () => {
		const summaries: FocusVisitSummary[] = [];
		const copies: string[] = [];
		const theme = readingBackgroundStyle("dark");
		function WithLayer() {
			return (
				<div style={{ position: "fixed", inset: 0 }}>
					<FocusReader
						theme={theme}
						scheme={theme.scheme}
						typography={readingTypography("focus", DEFAULT_READING_SETTINGS)}
						dimming={READING_DIMMING_PERCENT}
						movesWith="keys"
						initialBlock={0}
						onExit={() => copies.push("exit")}
						onCopy={(text) => copies.push(text)}
						onVisitEnd={(summary) => summaries.push(summary)}
					>
						<div className="aui-md">
							<p>Copy me.</p>
						</div>
						<Layer />
					</FocusReader>
				</div>
			);
		}
		function Layer() {
			useFocusLayer(true);
			return null;
		}
		const view = render(<WithLayer />);
		await expect.element(page.getByText("Copy me.")).toBeVisible();

		await userEvent.keyboard("{Escape}");
		await userEvent.keyboard("ab");
		await userEvent.keyboard("{Control>}f{/Control}");
		const node = page.getByText("Copy me.").element().firstChild!;
		const range = document.createRange();
		range.selectNodeContents(node);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
		page
			.getByTestId("focus-reader")
			.element()
			.dispatchEvent(new ClipboardEvent("copy", { bubbles: true }));
		view.unmount();

		expect(copies).toEqual(["Copy me."]);
		expect(summaries[0]).toMatchObject({ typingAttempts: 2, findAttempts: 1, copies: 1 });
	});
});
