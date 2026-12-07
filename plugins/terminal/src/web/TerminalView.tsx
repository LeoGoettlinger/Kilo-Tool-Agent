import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlertIcon, SquareTerminalIcon } from "lucide-react";

import type { DomainObjectState } from "@kilo-desktop/kernel";
import { useDomainObject, useDomainObjectState, useSdk } from "@kilo-desktop/kernel/web";
import { Theme } from "@kilo-desktop/plugin-shell/contracts";
import type { PaneProps } from "@kilo-desktop/plugin-work-sessions/contracts";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@kilo-desktop/ui/components/empty";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import type { TerminalPalette } from "@kilo-desktop/ui/themes/appearance-types";

import { TERMINAL_PORT, TERMINAL_SESSION_METADATA_KEY, Terminals } from "../contracts";
import { TERMINAL_PROTOCOL_VERSION, type TerminalIdentity } from "../contracts/session";
import {
	terminalFrameSrcFor,
	terminalThemeFor,
	trustedTerminalFrameMessageFrom,
} from "./terminal-frame-bridge";
import { followTerminalFocus } from "./terminal-focus";

const INITIAL_COLS = 120;
const INITIAL_ROWS = 30;

interface TerminalAppearance {
	readonly mode: "light" | "dark";
	readonly terminal: TerminalPalette | null;
}

const selectTheme = (state: DomainObjectState<typeof Theme>) => state;

/** Without kilo.shell's theme, the document's colour scheme. */
function documentAppearance(): TerminalAppearance {
	return {
		mode: document.documentElement.dataset["theme"] === "dark" ? "dark" : "light",
		terminal: null,
	};
}

/**
 * Whether `frame` has already navigated past its initial `about:blank` document.
 * `contentDocument` returns `null` once a cross-origin document commits (without
 * throwing) and the same-origin `Document` otherwise; posting with a cross-origin
 * targetOrigin while still at `about:blank` logs a browser console error.
 */
function isFramePastInitialBlank(frame: HTMLIFrameElement): boolean {
	const document = frame.contentDocument;
	return document === null || document.URL !== "about:blank";
}

function terminalThemeFromApp(appearance: TerminalAppearance, pane: HTMLElement | null) {
	const styles = getComputedStyle(document.documentElement);
	const scrollbarThumb = styles.getPropertyValue("--app-scrollbar-thumb").trim();
	const scrollbarThumbHover = styles.getPropertyValue("--app-scrollbar-thumb-hover").trim();
	const theme = terminalThemeFor(
		appearance.mode,
		{
			...(scrollbarThumb ? { scrollbarThumb } : {}),
			...(scrollbarThumbHover ? { scrollbarThumbHover } : {}),
		},
		appearance.terminal,
	);
	const paneBackground = pane ? getComputedStyle(pane).backgroundColor : "";
	return paneBackground
		? { ...theme, background: paneBackground, cursorAccent: paneBackground }
		: theme;
}

function TerminalNotice({
	qaId,
	icon,
	title,
	description,
}: {
	readonly qaId: string;
	readonly icon: ReactNode;
	readonly title: string;
	readonly description: string;
}) {
	return (
		<div className="bg-pane flex min-h-0 flex-1" data-qa-id={qaId}>
			<Empty>
				<EmptyHeader>
					<EmptyMedia variant="icon">{icon}</EmptyMedia>
					<EmptyTitle>{title}</EmptyTitle>
					<EmptyDescription>{description}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		</div>
	);
}

/**
 * A terminal pane: an iframe on the `terminal` embedded host, handed a port
 * to the pane's shell in main once it is ready. The pane id names the shell;
 * a theme change remounts the frame and replays the shell's history.
 */
export function TerminalView({ workSessionId, pane, workspaceId, directory }: PaneProps) {
	const sdk = useSdk();
	// Without a workspace the session's folder is a chat's internal scratch folder; start at home.
	const cwd = workspaceId === null ? null : directory;
	const terminals = useDomainObject(Terminals);
	const theme = useDomainObjectState(Theme, selectTheme);
	const viewRef = useRef<HTMLDivElement>(null);
	// State, not a ref: the frame remounts when frameKey changes and effects follow the new element.
	const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
	const connectedIdentityRef = useRef<TerminalIdentity | null>(null);
	const connectedWindowRef = useRef<WeakRef<Window> | null>(null);
	const appearance: TerminalAppearance = theme ?? documentAppearance();
	const appearanceRef = useLatestRef(appearance);
	const terminalId = pane.id;
	const terminalSessionId = pane.metadata[TERMINAL_SESSION_METADATA_KEY] ?? workSessionId;
	const defaultLabel = `Terminal ${String(pane.ordinal)}`;
	// ponytail: Ghostty 0.4 cannot repaint ANSI palettes. Reconnect to the same
	// PTY and replay its capped history; scroll/selection reset until Ghostty supports live themes.
	const frameKey = JSON.stringify([
		terminalSessionId,
		terminalId,
		appearance.mode,
		appearance.terminal,
	]);
	const frameSrc = terminalFrameSrcFor(
		window.location,
		import.meta.env["VITE_TERMINAL_ORIGIN"] as string | undefined,
	);
	const [connectionError, setConnectionError] = useState<string | null>(null);
	const available = terminals !== null && frameSrc !== undefined;

	useEffect(() => {
		if (!available || connectionError || !frame) return;
		return followTerminalFocus(sdk, frame);
	}, [available, connectionError, frame, sdk]);

	useEffect(() => {
		if (!available || frameSrc === undefined || !frame) return;
		// Resumed from a hidden `<Activity>` while this exact browsing context is
		// already connected: leave the live terminal untouched.
		if (frame.contentWindow && connectedWindowRef.current?.deref() === frame.contentWindow) return;
		const frameUrl = new URL(frameSrc);
		const frameOrigin = `${frameUrl.protocol}//${frameUrl.host}`;
		let port: MessagePort | null = null;
		let transferred = false;

		const ping = () => {
			if (transferred) return;
			const frameWindow = frame.contentWindow;
			if (!frameWindow || connectedWindowRef.current?.deref() === frameWindow) return;
			if (!isFramePastInitialBlank(frame)) return;
			frameWindow.postMessage(
				{ type: "terminal:ping", protocolVersion: TERMINAL_PROTOCOL_VERSION },
				frameOrigin,
			);
		};

		const onMessage = (event: MessageEvent<unknown>) => {
			const frameWindow = frame.contentWindow;
			const message = trustedTerminalFrameMessageFrom(event, frameWindow ?? null, frameOrigin);
			// Labels reach the pane title from main.
			if (message?.type !== "terminal:ready" || !frameWindow || transferred) return;
			try {
				const reconnecting =
					connectedIdentityRef.current?.sessionId === terminalSessionId &&
					connectedIdentityRef.current.terminalId === terminalId;
				port = sdk.ports.open(TERMINAL_PORT, {
					protocolVersion: TERMINAL_PROTOCOL_VERSION,
					sessionId: terminalSessionId,
					terminalId,
					...(!reconnecting && cwd ? { cwd } : {}),
					cols: INITIAL_COLS,
					rows: INITIAL_ROWS,
					initialLabel: defaultLabel,
				});
				frameWindow.postMessage(
					{
						type: "terminal:connect",
						protocolVersion: TERMINAL_PROTOCOL_VERSION,
						theme: terminalThemeFromApp(appearanceRef.current, viewRef.current),
					},
					frameOrigin,
					[port],
				);
				transferred = true;
				connectedWindowRef.current = new WeakRef(frameWindow);
				connectedIdentityRef.current = { sessionId: terminalSessionId, terminalId };
				setConnectionError(null);
			} catch (error) {
				port?.close();
				port = null;
				setConnectionError(error instanceof Error ? error.message : "Could not open the terminal.");
			}
		};

		window.addEventListener("message", onMessage);
		frame.addEventListener("load", ping);
		// If the iframe already loaded while effects were disconnected (e.g. hidden
		// under `<Activity>`), its initial `terminal:ready` was missed; ask it to re-announce.
		ping();
		return () => {
			window.removeEventListener("message", onMessage);
			frame.removeEventListener("load", ping);
			if (!transferred) port?.close();
		};
	}, [
		appearanceRef,
		available,
		cwd,
		defaultLabel,
		frame,
		frameSrc,
		sdk,
		terminalId,
		terminalSessionId,
	]);

	if (!terminals) {
		return (
			<TerminalNotice
				qaId="terminal-unavailable"
				icon={<SquareTerminalIcon aria-hidden="true" />}
				title="Terminals aren't available here"
				description="Terminals run in the desktop app."
			/>
		);
	}
	if (!frameSrc) {
		return (
			<TerminalNotice
				qaId="terminal-desktop-required"
				icon={<SquareTerminalIcon aria-hidden="true" />}
				title="Terminal unavailable"
				description="Terminal tabs are available in the desktop app."
			/>
		);
	}
	if (connectionError) {
		return (
			<TerminalNotice
				qaId="terminal-connection-error"
				icon={<CircleAlertIcon aria-hidden="true" />}
				title="Could not connect to the terminal"
				description={connectionError}
			/>
		);
	}
	return (
		<div ref={viewRef} className="bg-pane flex min-h-0 flex-1" data-qa-id="terminal-view">
			{/* First-party terminal UI isolated by its dedicated protocol origin and CSP; a sandbox granting scripts and same-origin would add no boundary. */}
			{/* react-doctor-disable-next-line react-doctor/iframe-missing-sandbox */}
			<iframe
				key={frameKey}
				ref={setFrame}
				src={frameSrc}
				title="Terminal"
				className="bg-pane min-h-0 flex-1 border-0"
				allow="clipboard-read; clipboard-write"
				data-qa-id="terminal-frame"
			/>
		</div>
	);
}

export const TerminalIcon = SquareTerminalIcon;
