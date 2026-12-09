import { use, useEffect, useLayoutEffect, useState, type FC, type ReactNode } from "react";

import { useContextKey } from "@kilo-desktop/kernel/web";
import type { TakeoverProps } from "@kilo-desktop/plugin-shell/contracts";
import { FocusRail, type FocusRailTarget } from "@kilo-desktop/ui/components/reading/focus-rail";
import {
	FocusReader,
	type FocusReaderProps,
} from "@kilo-desktop/ui/components/reading/focus-reader";
import { ReadingControl } from "@kilo-desktop/ui/components/reading/reading-control";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import { rememberExcerpt } from "@kilo-desktop/ui/lib/reading/excerpts";
import {
	readingBackgroundStyle,
	resolveReadingBackground,
} from "@kilo-desktop/ui/lib/reading/reading-theme";
import { READING_DIMMING_PERCENT } from "@kilo-desktop/ui/lib/reading/settings";
import { readingTypography } from "@kilo-desktop/ui/lib/reading/typography";

import { TurnWorkFoldContext } from "../tools/turn-work-fold-context";
import { chatBlockIndex, chatTargetOf, replyBlocks, type ChatFocusTarget } from "./chat-focus";
import {
	useChatReading,
	useFocusSession,
	useReadingPreferences,
	type ChatReading,
} from "./chat-reading";
import { useShortcutLabel } from "./use-shortcut-label";

export const TOGGLE_FOCUS = "kilo.chat/toggle-focus";

/**
 * A reply's answer text marked as a reading surface so the paragraph rail and
 * saved-text highlights find its blocks. Normal chat panes use standard App
 * Appearance; Reading Mode preferences apply only inside the Reading Mode take-over.
 */
export const ReplyTextSurface: FC<{ children: ReactNode }> = ({ children }) => {
	const inFold = use(TurnWorkFoldContext);
	if (inFold) return children;
	return <div data-reading-surface="reply">{children}</div>;
};

/** "Read from here" beside a pane's hovered paragraph; hidden in pop-out windows. */
export const PaneFocusRail: FC<{
	host: HTMLElement | null;
	onFocusFrom: (target: FocusRailTarget) => void;
	placement?: "inside" | "outside";
}> = ({ host, onFocusFrom, placement = "inside" }) => {
	const secondary = useContextKey("kernel/secondaryWindow");
	const shortcut = useShortcutLabel(TOGGLE_FOCUS);
	const context = useChatReading();
	if (secondary || !context) return null;
	return (
		<FocusRail
			host={host}
			onFocusFrom={onFocusFrom}
			placement={placement}
			{...(shortcut ? { shortcut } : {})}
			qaId="chat-focus-rail"
		/>
	);
};

/** The reply target a rail click means: the hovered block within its reply. */
export function replyTargetFromRail(target: FocusRailTarget): ChatFocusTarget | null {
	const first = target.block.elements[0];
	const message = first?.closest<HTMLElement>("[data-message-id]");
	const messageId = message?.dataset.messageId;
	if (!message || !messageId) return null;
	const block = replyBlocks(message).findIndex((candidate) => candidate.elements[0] === first);
	return { kind: "reply", messageId, block: Math.max(0, block) };
}

/**
 * The `kilo.chat/focus` take-over: full-window Reading Mode in Light, Sepia or
 * Dark, holding a container the source pane portals its content into. Top-right
 * carries the Aa settings button and Exit reading pill.
 */
export function createFocusTakeover(reading: ChatReading): FC<TakeoverProps> {
	return (props) => <ChatFocusTakeover {...props} reading={reading} />;
}

function ChatFocusTakeover({ close, reading }: TakeoverProps & { reading: ChatReading }) {
	const session = useFocusSession(reading);
	const preferences = useReadingPreferences(reading);
	const [container, setContainer] = useState<HTMLDivElement | null>(null);
	const sessionId = session?.id ?? null;

	useLayoutEffect(() => {
		reading.focus.setContainer(container);
	}, [container, reading]);
	const closeRef = useLatestRef(close);
	useEffect(() => {
		if (sessionId === null) {
			closeRef.current();
			return;
		}
		return reading.focus.hold(sessionId);
	}, [closeRef, reading, sessionId]);

	if (!session) return null;
	const background = resolveReadingBackground(preferences.settings, preferences.appTheme.mode);
	const theme = readingBackgroundStyle(background);
	const dimming = preferences.settings.dimOtherParagraphs ? READING_DIMMING_PERCENT : 0;

	return (
		<FocusReader
			key={session.id}
			theme={theme}
			scheme={theme.scheme}
			typography={readingTypography("focus", preferences.settings)}
			dimming={dimming}
			initialBlock={startBlock(session.target)}
			onExit={(request) => void reading.focus.exit(request)}
			onFocusChange={(index, block) =>
				reading.focus.focusedBlock(
					index,
					session.target.kind === "reply" && block ? (chatTargetOf(block) ?? undefined) : undefined,
				)
			}
			onCopy={(text) => rememberExcerpt(text, session.target.kind)}
			onVisitEnd={(summary) => reading.visitEnded(summary)}
			control={
				<ReadingControl
					settings={preferences.settings}
					onChange={(patch, setting) => preferences.update(patch, setting, "focus")}
					appMode={preferences.appTheme.mode}
					onOpenChange={(open) => {
						if (open) reading.track("reading-control-opened", { surface: "focus" });
					}}
					qaId="chat-reading-focus"
					{...(preferences.presets ? { presets: preferences.presets } : {})}
				/>
			}
			toastSlot={reading.setFocusToastSlot}
		>
			<div
				ref={setContainer}
				data-qa-id="chat-focus-content"
				data-focus-target={session.target.kind}
				data-shiki-theme={theme.shiki}
			/>
		</FocusReader>
	);
}

/** Where the reader starts: a reply's paragraph is found among the whole chat's blocks. */
function startBlock(target: ChatFocusTarget): FocusReaderProps["initialBlock"] {
	return target.kind === "reply" ? (blocks) => chatBlockIndex(blocks, target) : target.block;
}
