import { useAui, useAuiState } from "@assistant-ui/react";
import { PencilIcon } from "lucide-react";
import type { FC } from "react";

import { TooltipIconButton } from "../thread/tooltip-icon-button";
import {
	messageToComposerPrompt,
	restoreToComposer,
	useHasOpenCodeExtras,
	useIsAnsweredPrompt,
} from "./checkpoint-revert";
import { useRevertPending } from "./revert-pending";
import { useRevertAvailable } from "./use-revert-available";

/**
 * Edits an answered prompt in place. Saving the edit reverts to the prompt
 * and sends the edit (the runtime's `onEdit`), so it is offered exactly where
 * Revert is.
 */
export const EditMessageButton: FC = () => {
	const aui = useAui();
	const hasExtras = useHasOpenCodeExtras();
	const canEdit = useAuiState((s) => s.thread.capabilities.edit);
	const answered = useIsAnsweredPrompt();
	const revertAvailable = useRevertAvailable();
	const isRunning = useAuiState((s) => s.thread.isRunning);
	const { pendingId } = useRevertPending();

	if (!hasExtras || !canEdit || !answered || !revertAvailable) return null;

	const startEditing = () => {
		const message = aui.message.getState();
		aui.composer.beginEdit();
		// The editor starts from what Revert would put back in the composer,
		// rather than assistant-ui's own seeding (which also lifts file parts
		// out of the content, so attachments could show twice).
		void restoreToComposer(aui.composer, messageToComposerPrompt(message));
	};

	return (
		<TooltipIconButton
			tooltip={isRunning ? "Wait for agent to finish" : "Edit"}
			aria-label="Edit message"
			data-qa-id="kilo-edit-message-button"
			disabled={isRunning || pendingId !== null}
			onClick={startEditing}
		>
			<PencilIcon className="size-3.5" />
		</TooltipIconButton>
	);
};
