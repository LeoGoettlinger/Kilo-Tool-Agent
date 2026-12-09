import { describe, expect, it, vi } from "vitest";

import { TERMINAL_PROTOCOL_VERSION } from "../contracts/session.js";
import { TerminalFrameController, type TerminalFrameElements } from "./TerminalFrameController.js";

function createFakeElement(): HTMLElement {
	return new EventTarget() as unknown as HTMLElement;
}

function createElements(): TerminalFrameElements {
	return {
		container: createFakeElement(),
		scrollbar: createFakeElement(),
		scrollbarThumb: createFakeElement(),
		terminalState: createFakeElement(),
		status: createFakeElement(),
		error: createFakeElement(),
		accessibleOutput: createFakeElement(),
		restartButton: createFakeElement() as unknown as HTMLButtonElement,
	};
}

function createFakeHostWindow(parentPostMessage: ReturnType<typeof vi.fn>) {
	const listeners = new Map<string, Set<(event: unknown) => void>>();
	const parent = { postMessage: parentPostMessage };
	const hostWindow = {
		parent,
		addEventListener(type: string, listener: (event: unknown) => void) {
			let set = listeners.get(type);
			if (!set) listeners.set(type, (set = new Set()));
			set.add(listener);
		},
		removeEventListener(type: string, listener: (event: unknown) => void) {
			listeners.get(type)?.delete(listener);
		},
		dispatchMessage(event: {
			source: unknown;
			origin: string;
			data: unknown;
			ports?: readonly MessagePort[];
		}) {
			for (const listener of listeners.get("message") ?? []) {
				listener({ ports: [], ...event });
			}
		},
	};
	return {
		hostWindow: hostWindow as unknown as Window,
		parent,
		dispatchMessage: hostWindow.dispatchMessage,
	};
}

describe("TerminalFrameController", () => {
	it("re-announces terminal:ready on a trusted terminal:ping while unconnected", () => {
		const postMessage = vi.fn();
		const { hostWindow, parent, dispatchMessage } = createFakeHostWindow(postMessage);
		const controller = new TerminalFrameController({
			hostWindow,
			documentElement: createFakeElement(),
			trustedParentOrigin: "kilo-desktop://app",
			elements: createElements(),
			platform: "mac",
		});

		controller.start();
		expect(postMessage).toHaveBeenCalledTimes(1);
		expect(postMessage).toHaveBeenLastCalledWith(
			{ type: "terminal:ready", protocolVersion: TERMINAL_PROTOCOL_VERSION },
			"kilo-desktop://app",
		);

		// Untrusted origin or source is ignored.
		dispatchMessage({
			source: parent,
			origin: "https://evil.test",
			data: { type: "terminal:ping", protocolVersion: TERMINAL_PROTOCOL_VERSION },
		});
		dispatchMessage({
			source: {},
			origin: "kilo-desktop://app",
			data: { type: "terminal:ping", protocolVersion: TERMINAL_PROTOCOL_VERSION },
		});
		expect(postMessage).toHaveBeenCalledTimes(1);

		// Trusted ping causes the unconnected frame to re-announce terminal:ready.
		dispatchMessage({
			source: parent,
			origin: "kilo-desktop://app",
			data: { type: "terminal:ping", protocolVersion: TERMINAL_PROTOCOL_VERSION },
		});
		expect(postMessage).toHaveBeenCalledTimes(2);
		expect(postMessage).toHaveBeenLastCalledWith(
			{ type: "terminal:ready", protocolVersion: TERMINAL_PROTOCOL_VERSION },
			"kilo-desktop://app",
		);

		controller.dispose();
	});
});
