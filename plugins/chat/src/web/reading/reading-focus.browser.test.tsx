import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { definePlugin, KernelTelemetrySink, type TelemetryEnvelope } from "@kilo-desktop/kernel";
import { testManifest } from "@kilo-desktop/kernel/testing";
import { Reading, ReadingPresets } from "@kilo-desktop/plugin-shell/contracts";
import { readingBackgroundStyle } from "@kilo-desktop/ui/lib/reading/reading-theme";

import { chatPaneObject } from "../../contracts";
import { agentPane, chatSummary } from "../../test/chat-host";
import { assistantMessage, FakeKiloServer, userMessage } from "../../test/fake-kilo-server";
import { renderChat } from "../../test/render-chat";

afterEach(() => {
	vi.unstubAllGlobals();
});

const reply = (text: string) => ({ type: "text", text, time: { start: 3_000, end: 44_000 } });

const ANSWER = [
	"## Plan",
	"First we read the login handler.",
	"Then we fix the redirect after sign-in.",
	"Finally we add a regression test.",
].join("\n\n");

function telemetrySink(envelopes: TelemetryEnvelope[]) {
	return {
		manifest: testManifest("acme.sink", {
			contributes: { extensions: { "kernel/telemetry-sink": [{ id: "sink" }] } },
		}),
		main: definePlugin({
			register(sdk) {
				sdk.extensions.implement(KernelTelemetrySink, "sink", {
					deliver: (envelope) => void envelopes.push(envelope),
				});
			},
		}),
	};
}

const EARLIER_PROMPT = "Where does login start?";
const EARLIER_ANSWER = "Login starts in the session middleware.";

async function showReply(
	envelopes: TelemetryEnvelope[] = [],
	options: { strictMode?: boolean; earlierTurn?: boolean; withToolStep?: boolean } = {},
) {
	const server = new FakeKiloServer();
	const earlier = options.earlierTurn
		? [
				userMessage("ses_a", "msg_0", EARLIER_PROMPT),
				assistantMessage("ses_a", "msg_00", "msg_0", [reply(EARLIER_ANSWER)]),
			]
		: [];
	const prompt = userMessage("ses_a", "msg_1", "How do we fix login?");
	const msg2 = assistantMessage("ses_a", "msg_2", "msg_1", [
		...(options.withToolStep
			? [
					{
						type: "tool",
						callID: "call_read",
						tool: "read",
						state: {
							status: "completed",
							input: { filePath: "/projects/app/login.ts" },
							output: "export function login() {}",
							title: "login.ts",
							metadata: {},
							time: { start: 1, end: 2 },
						},
					},
				]
			: []),
		reply(ANSWER),
	]);
	const created = (msg2.info.time as { created: number }).created;
	(msg2.info as Record<string, unknown>).time = { created, completed: created + 41_000 };
	server.addChat({
		id: "ses_a",
		directory: "/projects/app",
		title: "Fix login",
		messages: [...earlier, prompt, msg2],
	});
	const host = await renderChat({
		server,
		pane: agentPane({ object: chatPaneObject("ses_a") }),
		chats: [chatSummary("ses_a")],
		plugins: [telemetrySink(envelopes)],
		...(options.strictMode ? { strictMode: true } : {}),
	});
	await expect
		.element(page.getByText("Then we fix the redirect after sign-in.").first())
		.toBeInTheDocument();
	return host;
}

const inFocus = () => page.getByTestId("chat-focus-content");

const REPLY_BLOCKS = [
	"Plan",
	"First we read the login handler.",
	"Then we fix the redirect after sign-in.",
	"Finally we add a regression test.",
];

describe("Reading Mode in the chat", () => {
	it("removes the floating Aa button from the chat and offers only the paragraph rail and last-message Read action", async () => {
		await showReply([], { earlierTurn: true });

		await expect.element(page.getByTestId("chat-reading-corner")).not.toBeInTheDocument();
		await expect.element(page.getByTestId("chat-reading-chat-trigger")).not.toBeInTheDocument();

		const readButtons = page.getByTestId("chat-message-read");
		expect(readButtons.elements()).toHaveLength(1);
		const lastMsgId = readButtons.element().closest<HTMLElement>("[data-message-id]")
			?.dataset.messageId;
		expect(lastMsgId).toBe("msg_2");
	});

	it("enters from the paragraph rail at the hovered paragraph, toggles 75% dimming in top-right Aa, and exits on Esc", async () => {
		await page.viewport(1200, 800);
		await showReply();
		const opacity = (text: string) =>
			(inFocus().getByText(text, { exact: true }).element() as HTMLElement).style.opacity;

		const para = page.getByText("Then we fix the redirect after sign-in.").first();
		await para.hover();
		const surfaceBox = para.element().closest("[data-reading-surface]")!.getBoundingClientRect();
		const railBox = page.getByTestId("chat-focus-rail").element().getBoundingClientRect();
		const y = (railBox.top + railBox.bottom) / 2;
		for (let x = surfaceBox.right - 2; x <= railBox.left + 8; x += 2) {
			document
				.elementFromPoint(x, y)
				?.dispatchEvent(
					new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y, buttons: 0 }),
				);
			await expect.element(page.getByTestId("chat-focus-rail")).toBeVisible();
		}
		await page.getByRole("button", { name: "Read from here" }).click();

		await expect.element(page.getByTestId("shell-takeover")).toBeVisible();
		// Dimming is off by default on first entry
		expect(opacity("First we read the login handler.")).toBe("");
		expect(opacity("Then we fix the redirect after sign-in.")).toBe("");

		// Turn on Dim other paragraphs from top-right Aa -> dims other paragraphs at 75%
		await page.getByTestId("chat-reading-focus-trigger").click();
		await page.getByTestId("chat-reading-focus-dimming-switch").click();
		await userEvent.keyboard("{Escape}"); // closes Aa popover

		await expect.poll(() => opacity("Then we fix the redirect after sign-in.")).toBe("");
		expect(Number.parseFloat(opacity("First we read the login handler."))).toBeLessThan(0.3);

		await userEvent.keyboard("{ArrowDown}");
		await expect.poll(() => opacity("Finally we add a regression test.")).toBe("");

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("shell-takeover")).not.toBeInTheDocument();
	});

	it("enters from the Read button below the last message at the start of that reply, rendering YOU and hidden tool steps", async () => {
		const envelopes: TelemetryEnvelope[] = [];
		const host = await showReply(envelopes, { earlierTurn: true, withToolStep: true });
		await host.host.renderer.kernelSdk.domainObjects
			.get(Reading)!
			.methods.update({ dimOtherParagraphs: true });
		const opacity = (text: string) =>
			(inFocus().getByText(text, { exact: true }).element() as HTMLElement).style.opacity;

		await page.getByTestId("chat-message-read").click();

		await expect.element(page.getByTestId("shell-takeover")).toBeVisible();
		// Starts at block 0 ("Plan") of the last reply ("msg_2") once painted
		await expect.poll(() => opacity("First we read the login handler.")).not.toBe("");
		expect(opacity("Plan")).toBe("");

		await expect.element(inFocus().getByText("YOU").first()).toBeVisible();
		await expect
			.element(inFocus().getByTestId("chat-focus-turn-work"))
			.toHaveTextContent("1 tool step hidden · Worked for 41s");

		for (const text of [EARLIER_PROMPT, EARLIER_ANSWER, "How do we fix login?"]) {
			await expect.element(inFocus().getByText(text)).toBeInTheDocument();
		}

		// ↑ walks back through every block before it, prompts included, to the first prompt.
		const beforePlan = [EARLIER_PROMPT, EARLIER_ANSWER, "How do we fix login?"];
		for (let index = beforePlan.length - 1; index >= 0; index -= 1) {
			await userEvent.keyboard("{ArrowUp}");
			await expect.poll(() => opacity(beforePlan[index]!)).toBe("");
		}

		await expect
			.poll(() => envelopes.find(({ name }) => name === "Focus Entered")?.data)
			.toMatchObject({ surface: "reply", source: "action-bar" });

		await page.getByTestId("focus-exit").click();
		await expect.element(page.getByTestId("shell-takeover")).not.toBeInTheDocument();
	});

	it("places the Aa button in the top-right beside Exit reading and keeps normal chat unaffected by Reading Mode settings", async () => {
		const host = await showReply([], { strictMode: true });
		const normalParagraph = () =>
			page.getByText("First we read the login handler.").first().element() as HTMLElement;
		const thread = () => page.getByTestId("kilo-chat-thread").element() as HTMLElement;
		const initialChatSize = getComputedStyle(normalParagraph()).fontSize;

		await host.host.renderer.kernelSdk.domainObjects.get(Reading)!.methods.update({
			background: "sepia",
			font: "serif",
			textSizeStep: 4,
		});

		// Normal chat stays in standard App Appearance
		expect(thread().style.getPropertyValue("--background")).toBe("");
		expect(getComputedStyle(normalParagraph()).fontSize).toBe(initialChatSize);

		await page.getByTestId("chat-message-read").click();
		await expect.element(page.getByTestId("shell-takeover")).toBeVisible();

		const triggerBox = page
			.getByTestId("chat-reading-focus-trigger")
			.element()
			.getBoundingClientRect();
		const exitBox = page.getByTestId("focus-exit").element().getBoundingClientRect();
		expect(triggerBox.right).toBeLessThan(exitBox.left + 1);
		expect(triggerBox.top).toBeLessThan(80);

		const sepia = readingBackgroundStyle("sepia").style as Record<string, string>;
		expect(
			(page.getByTestId("focus-reader").element() as HTMLElement).style.getPropertyValue(
				"--background",
			),
		).toBe(sepia["--background"]);

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("shell-takeover")).not.toBeInTheDocument();
	});

	it("prompts Update / Create new in place when tweaking a saved preset, and reports save errors on settings", async () => {
		const envelopes: TelemetryEnvelope[] = [];
		const host = await showReply(envelopes);
		const changed = () => envelopes.filter(({ name }) => name === "Reading Setting Changed");

		await page.getByTestId("chat-message-read").click();
		await page.getByTestId("chat-reading-focus-trigger").click();

		// Save initial configuration as preset "test"
		await page.getByTestId("chat-reading-focus-preset-save").click();
		await page.getByTestId("chat-reading-focus-preset-name").fill("test");
		await page.getByTestId("chat-reading-focus-preset-save-confirm").click();
		await expect
			.element(page.getByTestId("chat-reading-focus-presets-trigger"))
			.toHaveTextContent("test");

		// Tweak background and text width -> widens column and prompts Create new + boxed Update in place
		await page.getByTestId("chat-reading-focus-background-sepia").click();
		await page.getByTestId("chat-reading-focus-width-2").click();
		await expect.poll(() => changed()).toHaveLength(2);
		expect(page.getByTestId("focus-reader-content").element().getAttribute("style")).toContain(
			"max-width: 1188px",
		);
		await expect.element(page.getByTestId("chat-reading-focus-preset-create-new")).toBeVisible();
		await expect.element(page.getByTestId("chat-reading-focus-preset-update")).toBeVisible();
		await page.getByTestId("chat-reading-focus-preset-update").click();
		await expect
			.element(page.getByTestId("chat-reading-focus-preset-update"))
			.not.toBeInTheDocument();
		expect(
			host.host.renderer.kernelSdk.domainObjects.get(ReadingPresets)!.getState().presets[0]
				?.settings,
		).toMatchObject({ background: "sepia", columnWidth: 2 });

		const stored = host.host.storage.saved;
		stored.set = () => {
			throw new Error("disk full");
		};
		await page.getByTestId("chat-reading-focus-background-light").click();

		await expect.element(page.getByText("Couldn't save the reading setting").first()).toBeVisible();
		expect(changed()).toHaveLength(2);
		expect(host.host.renderer.kernelSdk.domainObjects.get(Reading)!.getState().background).toBe(
			"sepia",
		);
	});

	it("reports entering and leaving Reading Mode without any text, including via shortcut", async () => {
		const envelopes: TelemetryEnvelope[] = [];
		const host = await showReply(envelopes);
		await expect
			.poll(() => host.host.renderer.contextKeys.get("kilo.chat/focusAvailable"))
			.toBe(true);

		await host.run("toggle-focus");
		await expect.element(inFocus()).toBeInTheDocument();
		await expect
			.poll(() => envelopes.find(({ name }) => name === "Focus Entered")?.data)
			.toMatchObject({ source: "shortcut", blockCount: "2-5", streaming: false });

		await userEvent.keyboard("{Escape}");
		await expect.element(page.getByTestId("shell-takeover")).not.toBeInTheDocument();
		await expect
			.poll(() => envelopes.map(({ name }) => name).filter((name) => name.startsWith("Focus")))
			.toEqual(["Focus Entered", "Focus Exited"]);
		expect(JSON.stringify(envelopes.map(({ data }) => data))).not.toMatch(/login|redirect/u);
	});

	it("saves text selected in Reading Mode, marked in the reading background's inverted colours", async () => {
		const host = await showReply();
		await page.getByText(REPLY_BLOCKS[3]!).first().hover();
		await page.getByRole("button", { name: "Read from here" }).click();
		const paragraph = inFocus().getByText("Finally we add a regression test.").element();
		const node = [...paragraph.childNodes].find((child): child is Text => child instanceof Text)!;
		const range = document.createRange();
		range.setStart(node, node.data.indexOf("regression"));
		range.setEnd(node, node.data.indexOf("regression") + "regression test".length);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
		paragraph.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));

		await page.getByTestId("chat-selection-menu-save").click();

		await expect
			.poll(() => host.workSessions.saved().state.items.map(({ text }) => text))
			.toEqual(["regression test"]);
		await expect
			.element(page.getByTestId("focus-reader").getByRole("status").getByText("Added to Saved"))
			.toBeVisible();
		await expect.element(page.getByTestId("focus-hint")).not.toBeVisible();
	});
});
