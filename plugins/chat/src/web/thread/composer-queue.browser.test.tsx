import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { KernelKeybindings } from "@kilo-desktop/kernel";

import { chatPaneObject } from "../../contracts";
import { agentPane, chatSummary } from "../../test/chat-host";
import { FakeKiloServer, userMessage, type RecordedRequest } from "../../test/fake-kilo-server";
import { renderChat } from "../../test/render-chat";

const input = () => page.getByTestId("kilo-composer-input");
const items = () => page.getByTestId("kilo-composer-queue-item");
const itemText = (index: number) => items().nth(index).getByTestId("kilo-composer-queue-text");

const textOf = (request: RecordedRequest) =>
	(request.body as { parts: { type: string; text?: string }[] }).parts
		.filter((part) => part.type === "text")
		.map((part) => part.text)
		.join("");

/** A chat that is working, with `texts` queued behind its turn; `sendKey` overrides Enter to send. */
async function queueBehindTurn(texts: readonly string[], sendKey?: string) {
	const server = new FakeKiloServer();
	server.addChat({
		id: "ses_a",
		directory: "/projects/app",
		title: "Chat",
		messages: [userMessage("ses_a", "msg_1", "Hello")],
	});
	const host = await renderChat({
		server,
		pane: agentPane({ object: chatPaneObject("ses_a") }),
		chats: [chatSummary("ses_a")],
	});
	if (sendKey) {
		await host.host.renderer.kernelSdk.domainObjects
			.get(KernelKeybindings)!
			.methods.setOverride({ command: "kilo.chat/send-message", chord: sendKey });
	}
	await expect.element(page.getByText("Hello")).toBeVisible();
	await vi.waitFor(() => expect(server.openStreams).toBe(1));
	server.emit("session.status", { sessionID: "ses_a", status: { type: "busy" } });
	await expect.element(page.getByTestId("kilo-composer-stop")).toBeVisible();
	for (const text of texts) {
		await userEvent.fill(input(), text);
		await page.getByTestId("kilo-composer-queue-submit").click();
	}
	await expect
		.element(page.getByTestId("kilo-composer-queue-toggle"))
		.toHaveTextContent(`${texts.length} queued`);
	return server;
}

const endTurn = (server: FakeKiloServer) => {
	server.emit("session.status", { sessionID: "ses_a", status: { type: "idle" } });
	server.emit("session.idle", { sessionID: "ses_a" });
};

describe("the composer's queue", () => {
	it("collapses and expands its list", async () => {
		await queueBehindTurn(["First"]);
		await expect.element(items().getByText("First")).toBeVisible();

		await page.getByTestId("kilo-composer-queue-toggle").click();
		expect(items().query()).toBeNull();
		await page.getByTestId("kilo-composer-queue-toggle").click();

		await expect.element(items().getByText("First")).toBeVisible();
	});

	it("deletes a queued prompt before it is sent", async () => {
		const server = await queueBehindTurn(["First", "Second"]);

		await items().first().getByTestId("kilo-composer-queue-delete").click();
		await expect
			.element(page.getByTestId("kilo-composer-queue-toggle"))
			.toHaveTextContent("1 queued");
		endTurn(server);

		await vi.waitFor(() =>
			expect(server.requestsTo("POST", "/session/ses_a/prompt_async").map(textOf)).toEqual([
				"Second",
			]),
		);
	});

	it("holds what waits while paused and sends it once resumed", async () => {
		const server = await queueBehindTurn(["First"]);

		await page.getByTestId("kilo-composer-queue-pause").click();
		await expect.element(page.getByTestId("kilo-composer-queue-paused")).toBeVisible();
		endTurn(server);
		await expect.element(page.getByTestId("kilo-composer-stop")).not.toBeInTheDocument();
		expect(server.requestsTo("POST", "/session/ses_a/prompt_async")).toEqual([]);

		await page.getByRole("button", { name: "Resume queue" }).click();

		await vi.waitFor(() =>
			expect(server.requestsTo("POST", "/session/ses_a/prompt_async").map(textOf)).toEqual([
				"First",
			]),
		);
	});

	it("edits a queued prompt in place, or leaves it as it was on cancel", async () => {
		const server = await queueBehindTurn(["First", "Second"]);

		await items().first().getByTestId("kilo-composer-queue-edit").click();
		await expect.element(page.getByTestId("kilo-composer-queue-editing")).toBeVisible();
		await userEvent.fill(page.getByTestId("kilo-composer-queue-edit-input"), "Not this");
		await page.getByTestId("kilo-composer-queue-edit-cancel").click();
		await expect.element(itemText(0)).toHaveTextContent("First");

		await items().first().getByTestId("kilo-composer-queue-edit").click();
		await userEvent.fill(page.getByTestId("kilo-composer-queue-edit-input"), "First, edited");
		await page.getByTestId("kilo-composer-queue-edit-save").click();
		await expect.element(itemText(0)).toHaveTextContent("First, edited");
		await expect.element(page.getByTestId("kilo-composer-queue-editing")).not.toBeInTheDocument();

		endTurn(server);
		await vi.waitFor(() =>
			expect(server.requestsTo("POST", "/session/ses_a/prompt_async").map(textOf)[0]).toBe(
				"First, edited",
			),
		);
	});

	it("adds a line on Enter and saves on ⌘/Ctrl+Enter when that sends", async () => {
		await queueBehindTurn(["First"], "Meta+Enter");

		await expect.element(items().first().getByText("⌘", { exact: true })).toBeInTheDocument();
		await items().first().getByTestId("kilo-composer-queue-edit").click();
		await userEvent.keyboard("{Enter}more");
		await expect
			.element(page.getByTestId("kilo-composer-queue-edit-input"))
			.toHaveValue("First\nmore");

		await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
		await expect.element(page.getByTestId("kilo-composer-queue-editing")).not.toBeInTheDocument();
		await expect.element(itemText(0)).toHaveTextContent("First more");
	});

	it("moves a queued prompt with the keyboard", async () => {
		await queueBehindTurn(["First", "Second"]);

		const grip = items().nth(1).getByTestId("kilo-composer-queue-grip");
		(grip.element() as HTMLElement).focus();
		await userEvent.keyboard("{ArrowUp}");

		await expect
			.element(page.getByTestId("kilo-composer-queue-announcer"))
			.toHaveTextContent("Moved to position 1 of 2");
		await expect.element(itemText(0)).toHaveTextContent("Second");
	});

	it("sends a queued prompt now, stopping the turn", async () => {
		const server = await queueBehindTurn(["First"]);

		await items().first().getByTestId("kilo-composer-queue-send-now").click();

		await vi.waitFor(() =>
			expect(server.requestsTo("POST", "/session/ses_a/abort").length).toBeGreaterThan(0),
		);
	});
});
