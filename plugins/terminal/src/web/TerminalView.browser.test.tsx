import { act, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import type { TerminalPalette } from "@kilo-desktop/ui/themes/appearance-types";

import { terminalFrameConnectSchema } from "../contracts/frame";
import { TERMINAL_PROTOCOL_VERSION } from "../contracts/session";
import {
	DARK_THEME,
	loadedFrame,
	readyFrame,
	renderTerminalHost,
	stubTerminalOrigin,
	terminalFrame,
	terminalPane,
} from "../test/terminal-host";

afterEach(() => {
	cleanup();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	document.documentElement.style.removeProperty("--pane-surface");
	document.documentElement.style.removeProperty("--app-scrollbar-thumb");
	document.documentElement.style.removeProperty("--app-scrollbar-thumb-hover");
});

describe("TerminalView", () => {
	it("starts a terminal without a folder so main uses the home directory", async () => {
		stubTerminalOrigin();
		const { opened } = await renderTerminalHost();
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		await readyFrame();

		await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
		expect(opened.mock.calls[0]![0]).not.toHaveProperty("cwd");
	});

	it("starts a no-workspace session's terminal at home, not in its chat's folder", async () => {
		stubTerminalOrigin();
		const { opened } = await renderTerminalHost({
			workspaceId: null,
			directory: "/app-data/chats/session-1",
		});
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		await readyFrame();

		await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
		expect(opened.mock.calls[0]![0]).not.toHaveProperty("cwd");
	});

	it("connects the trusted frame to the pane's shell in the session's folder", async () => {
		stubTerminalOrigin();
		document.documentElement.style.setProperty("--pane-surface", "#181818");
		document.documentElement.style.setProperty("--app-scrollbar-thumb", "#111111");
		document.documentElement.style.setProperty("--app-scrollbar-thumb-hover", "#222222");
		const { opened } = await renderTerminalHost({
			pane: terminalPane({ ordinal: 2, metadata: { terminalSessionId: "ses_origin" } }),
			workspaceId: "ws_1",
			directory: "/workspace",
		});
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		const { postMessage } = await readyFrame();

		await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
		expect(opened).toHaveBeenCalledWith({
			protocolVersion: TERMINAL_PROTOCOL_VERSION,
			sessionId: "ses_origin",
			terminalId: "pane_1",
			cwd: "/workspace",
			cols: 120,
			rows: 30,
			initialLabel: "Terminal 2",
		});
		const connect = terminalFrameConnectSchema.parse(postMessage.mock.calls.at(-1)?.[0]);
		expect(connect.theme.background).toBe("rgb(24, 24, 24)");
		expect(connect.theme.cursorAccent).toBe("rgb(24, 24, 24)");
		expect(connect.theme.scrollbarThumb).toBe("#111111");
		expect(connect.theme.foreground).toBe("#e1e8f0");
	});

	it("ignores messages from anything but its frame", async () => {
		stubTerminalOrigin();
		const { opened } = await renderTerminalHost();
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		await readyFrame("https://evil.test");
		window.dispatchEvent(
			new MessageEvent("message", {
				origin: window.location.origin,
				source: terminalFrame().contentWindow,
				data: { type: "terminal:label", protocolVersion: TERMINAL_PROTOCOL_VERSION, label: "vim" },
			}),
		);

		expect(opened).not.toHaveBeenCalled();
	});

	it.each([
		{ workSessionId: "wses_1", paneId: "pane_2" },
		{ workSessionId: "wses_2", paneId: "pane_1" },
	])(
		"reuses the shell on a theme reconnect and starts $workSessionId/$paneId in the latest folder",
		async ({ workSessionId, paneId }) => {
			stubTerminalOrigin();
			const view = await renderTerminalHost({
				workspaceId: "ws_1",
				directory: "/workspace-one",
			});
			await expect.element(page.getByTestId("terminal-frame")).toBeVisible();
			const lastArgs = () => view.opened.mock.lastCall?.[0];

			const { frame } = await readyFrame();
			await vi.waitFor(() => expect(lastArgs()).toMatchObject({ cwd: "/workspace-one" }));

			view.rerender({ workspaceId: "ws_1", directory: "/workspace-two" });
			expect(document.querySelector('[data-qa-id="terminal-frame"]')).toBe(frame);

			await act(async () =>
				view.setTheme({
					...DARK_THEME,
					themeId: "dracula",
					terminal: { red: "#ff5555" } as TerminalPalette,
				}),
			);
			const reconnected = await readyFrame();
			expect(reconnected.frame).not.toBe(frame);
			await vi.waitFor(() => expect(view.opened).toHaveBeenCalledTimes(2));
			expect(
				terminalFrameConnectSchema.parse(reconnected.postMessage.mock.calls.at(-1)?.[0]).theme.red,
			).toBe("#ff5555");
			expect(lastArgs()).toMatchObject({ sessionId: "wses_1", terminalId: "pane_1" });
			expect(lastArgs()).not.toHaveProperty("cwd");

			view.rerender({
				workSessionId,
				pane: terminalPane({ id: paneId }),
				workspaceId: "ws_1",
				directory: "/workspace-two",
			});
			expect((await readyFrame()).frame).not.toBe(reconnected.frame);
			await vi.waitFor(() => expect(view.opened).toHaveBeenCalledTimes(3));
			expect(lastArgs()).toMatchObject({
				sessionId: workSessionId,
				terminalId: paneId,
				cwd: "/workspace-two",
			});
		},
	);

	it("follows the document's colour scheme without kilo.shell's theme", async () => {
		stubTerminalOrigin();
		delete document.documentElement.dataset["theme"];
		const { opened } = await renderTerminalHost({}, { withoutTheme: true });
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		const { postMessage } = await readyFrame();

		await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
		expect(
			terminalFrameConnectSchema.parse(postMessage.mock.calls.at(-1)?.[0]).theme.foreground,
		).toBe("#222934");
	});

	it("shows why it couldn't connect", async () => {
		stubTerminalOrigin();
		const { sdk } = await renderTerminalHost();
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();
		vi.spyOn(sdk.ports, "open").mockImplementation(() => {
			throw new Error("No port for you.");
		});

		await readyFrame();

		await expect.element(page.getByTestId("terminal-connection-error")).toBeVisible();
		await expect.element(page.getByText("No port for you.")).toBeVisible();
	});

	it("says terminals aren't available where main runs no shells", async () => {
		stubTerminalOrigin();
		await renderTerminalHost({}, { withoutMain: true });

		await expect.element(page.getByTestId("terminal-unavailable")).toBeVisible();
		await expect.element(page.getByText("Terminals aren't available here")).toBeVisible();
	});

	it("needs the desktop app's terminal host", async () => {
		await renderTerminalHost();

		await expect.element(page.getByTestId("terminal-desktop-required")).toBeVisible();
	});

	it("keeps a connected frame alive across Activity hide/show without pinging or reconnecting", async () => {
		stubTerminalOrigin();
		const view = await renderTerminalHost();
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		const { frame, postMessage } = await readyFrame();
		await vi.waitFor(() => expect(view.opened).toHaveBeenCalledOnce());
		postMessage.mockClear();

		view.rerender({}, "hidden");
		view.rerender({}, "visible");
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		expect(terminalFrame()).toBe(frame);
		expect(postMessage).not.toHaveBeenCalled();
		expect(view.opened).toHaveBeenCalledOnce();
	});

	it("pings an already-loaded frame that finished loading while hidden under Activity", async () => {
		stubTerminalOrigin();
		const view = await renderTerminalHost({}, { activityMode: "hidden" });

		// The frame loads while Activity keeps effects disconnected, so its initial ready is missed.
		const { frame, postMessage } = await loadedFrame();
		expect(view.opened).not.toHaveBeenCalled();

		view.rerender({}, "visible");
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		await vi.waitFor(() =>
			expect(postMessage).toHaveBeenCalledWith(
				{ type: "terminal:ping", protocolVersion: TERMINAL_PROTOCOL_VERSION },
				window.location.origin,
			),
		);

		// Once the frame answers the ping with terminal:ready, the port connects.
		window.dispatchEvent(
			new MessageEvent("message", {
				origin: window.location.origin,
				source: frame.contentWindow,
				data: { type: "terminal:ready", protocolVersion: TERMINAL_PROTOCOL_VERSION },
			}),
		);
		await vi.waitFor(() => expect(view.opened).toHaveBeenCalledOnce());
	});

	it("pings and reconnects if the frame reloads while hidden under Activity", async () => {
		stubTerminalOrigin();
		const view = await renderTerminalHost({
			workspaceId: "ws_1",
			directory: "/workspace-one",
		});
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		const initial = await readyFrame();
		await vi.waitFor(() => expect(view.opened).toHaveBeenCalledOnce());

		view.rerender({ workspaceId: "ws_1", directory: "/workspace-one" }, "hidden");
		// Simulate an ancestor moving the iframe in the DOM while hidden, resetting its browsing context.
		initial.frame.parentElement!.appendChild(initial.frame);
		const reloaded = await loadedFrame();
		expect(view.opened).toHaveBeenCalledOnce();

		view.rerender({ workspaceId: "ws_1", directory: "/workspace-one" }, "visible");
		await expect.element(page.getByTestId("terminal-frame")).toBeVisible();

		await vi.waitFor(() =>
			expect(reloaded.postMessage).toHaveBeenCalledWith(
				{ type: "terminal:ping", protocolVersion: TERMINAL_PROTOCOL_VERSION },
				window.location.origin,
			),
		);

		window.dispatchEvent(
			new MessageEvent("message", {
				origin: window.location.origin,
				source: reloaded.frame.contentWindow,
				data: { type: "terminal:ready", protocolVersion: TERMINAL_PROTOCOL_VERSION },
			}),
		);
		await vi.waitFor(() => expect(view.opened).toHaveBeenCalledTimes(2));
		expect(view.opened.mock.lastCall?.[0]).not.toHaveProperty("cwd");
	});
});
