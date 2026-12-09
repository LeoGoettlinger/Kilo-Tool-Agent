import { z } from "zod";
import { defineDomainObject, method } from "@kilo-desktop/kernel";

export const mailProviderSchema = z.enum(["google", "microsoft", "imap"]);
export const mailAutomationSchema = z.enum(["read-only", "approve-every-action", "automatic"]);
export const MailAccounts = defineDomainObject({
	id: "kilo.core/mail-accounts",
	home: "main",
	description: "Connected email accounts, authorization and automation policy.",
	state: z.object({
		accounts: z.array(
			z.object({
				id: z.string().min(1).max(128),
				provider: mailProviderSchema,
				email: z.string().email(),
			}),
		),
		activeAccountId: z.string().nullable(),
		connected: z.boolean(),
		automation: mailAutomationSchema,
	}),
	methods: {
		startOAuth: method(
			z.object({ provider: z.enum(["google", "microsoft"]), clientId: z.string().min(1).max(512) }),
			z.object({ connected: z.boolean(), accountId: z.string() }),
		),
		connectImap: method(
			z.object({
				email: z.string().email(),
				username: z.string().min(1).max(320),
				password: z.string().min(1).max(2048),
				imapHost: z.string().min(1).max(253),
				imapPort: z.number().int().min(1).max(65535),
				smtpHost: z.string().min(1).max(253),
				smtpPort: z.number().int().min(1).max(65535),
				imapSecure: z.boolean(),
				smtpSecure: z.boolean(),
			}),
			z.object({ connected: z.boolean(), accountId: z.string() }),
		),
		setActive: method(
			z.object({ accountId: z.string().min(1).max(128) }),
			z.object({ activeAccountId: z.string() }),
		),
		disconnect: method(
			z.object({ accountId: z.string().optional() }),
			z.object({
				connected: z.boolean(),
				accountId: z.string().nullable(),
				remoteRevoked: z.boolean().nullable(),
			}),
		),
		setAutomation: method(
			z.object({ mode: mailAutomationSchema }),
			z.object({ mode: mailAutomationSchema }),
		),
	},
});
export type MailProvider = z.infer<typeof mailProviderSchema>;
export type MailAutomation = z.infer<typeof mailAutomationSchema>;
