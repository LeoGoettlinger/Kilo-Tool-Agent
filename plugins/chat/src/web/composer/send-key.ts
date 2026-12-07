import {
	formatChord,
	hasCommandModifier,
	KernelKeybindings,
	parseChord,
	type KeyChord,
} from "@kilo-desktop/kernel";
import { useDomainObjectState, useKernel, type RendererKernel } from "@kilo-desktop/kernel/web";

import { CHAT_COMMANDS } from "../../contracts/commands";

export type SendMode = "enter" | "ctrlEnter";

/**
 * The kernel resolves from its own state; `override` is taken only so the
 * result is recomputed when the user's pick changes.
 */
function resolvedSendChord(
	keyboard: RendererKernel["keyboard"],
	_override: string | null | undefined,
): string | undefined {
	return keyboard.resolution().byCommand[CHAT_COMMANDS.sendMessage]?.[0];
}

/** The send chord when it takes ⌘/Ctrl (the default or the user's pick in Settings → Shortcuts). */
function useModifiedSendChord(): KeyChord | null {
	const override = useDomainObjectState(
		KernelKeybindings,
		(state) => state.overrides[CHAT_COMMANDS.sendMessage],
	);
	const resolved = resolvedSendChord(useKernel().keyboard, override);
	const chord = resolved ? parseChord(resolved) : null;
	return chord && hasCommandModifier(chord) ? chord : null;
}

export function useSendMode(): SendMode {
	return useModifiedSendChord() ? "ctrlEnter" : "enter";
}

/** The send key's modifier as the platform writes it ("⌘", "Ctrl"), or null for plain Enter. */
export function useSendModifierLabel(): string | null {
	const chord = useModifiedSendChord();
	const { platform } = useKernel().keyboard;
	if (!chord) return null;
	return formatChord(chord, platform)
		.slice(0, -1)
		.join(platform === "mac" ? "" : "+");
}

/** Whether an Enter press sends (or queues, steers, runs a command) in this mode. */
export function isSendEnter<Event extends KeyboardEvent>(
	event: Event | null,
	mode: SendMode | "none" | undefined,
): event is Event {
	if (!event || event.shiftKey || event.isComposing || mode === "none") return false;
	const modified = event.ctrlKey || event.metaKey;
	return mode === "ctrlEnter" ? modified : !modified;
}
