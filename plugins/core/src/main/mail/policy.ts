import type { MailAutomation } from "../../contracts/mail";

export type MailToolApproval = "proceed" | { readonly ask: string } | { readonly reject: string };

/** Snapshotted into newly created chats by kilo.core's tool-approval decision point. */
export function mailSendApproval(mode: MailAutomation): MailToolApproval {
	switch (mode) {
		case "read-only":
			return { reject: "Email sending is disabled by the read-only email policy." };
		case "approve-every-action":
			return { ask: "Approve sending this email?" };
		case "automatic":
			return "proceed";
		default:
			return { reject: "Unknown email automation policy." };
	}
}
