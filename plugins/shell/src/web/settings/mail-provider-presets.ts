import type { MailProvider } from "@kilo-desktop/plugin-core/contracts";

export type ProviderChoice = MailProvider | "infomaniak" | "gmx" | "proton-bridge";

export const IMAP_PRESETS: Record<
	Exclude<ProviderChoice, "google" | "microsoft">,
	{
		imapHost: string;
		imapPort: number;
		smtpHost: string;
		smtpPort: number;
		imapSecure: boolean;
		smtpSecure: boolean;
	}
> = {
	imap: {
		imapHost: "",
		imapPort: 993,
		smtpHost: "",
		smtpPort: 465,
		imapSecure: true,
		smtpSecure: true,
	},
	infomaniak: {
		imapHost: "imap.infomaniak.com",
		imapPort: 993,
		smtpHost: "smtp.infomaniak.com",
		smtpPort: 465,
		imapSecure: true,
		smtpSecure: true,
	},
	gmx: {
		imapHost: "imap.gmx.net",
		imapPort: 993,
		smtpHost: "mail.gmx.net",
		smtpPort: 465,
		imapSecure: true,
		smtpSecure: true,
	},
	"proton-bridge": {
		imapHost: "127.0.0.1",
		imapPort: 1143,
		smtpHost: "127.0.0.1",
		smtpPort: 1025,
		imapSecure: false,
		smtpSecure: false,
	},
};
