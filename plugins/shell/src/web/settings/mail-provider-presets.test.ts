import { describe, expect, it } from "vitest";
import { IMAP_PRESETS } from "./mail-provider-presets";

describe("IMAP provider presets", () => {
	it("prefills Infomaniak and GMX implicit TLS endpoints", () => {
		expect(IMAP_PRESETS.infomaniak).toEqual({
			imapHost: "imap.infomaniak.com",
			imapPort: 993,
			smtpHost: "smtp.infomaniak.com",
			smtpPort: 465,
			imapSecure: true,
			smtpSecure: true,
		});
		expect(IMAP_PRESETS.gmx).toEqual({
			imapHost: "imap.gmx.net",
			imapPort: 993,
			smtpHost: "mail.gmx.net",
			smtpPort: 465,
			imapSecure: true,
			smtpSecure: true,
		});
	});

	it("uses local STARTTLS endpoints for Proton Bridge", () => {
		expect(IMAP_PRESETS["proton-bridge"]).toEqual({
			imapHost: "127.0.0.1",
			imapPort: 1143,
			smtpHost: "127.0.0.1",
			smtpPort: 1025,
			imapSecure: false,
			smtpSecure: false,
		});
	});

	it("leaves generic hostnames blank while retaining secure common ports", () => {
		expect(IMAP_PRESETS.imap).toEqual({
			imapHost: "",
			imapPort: 993,
			smtpHost: "",
			smtpPort: 465,
			imapSecure: true,
			smtpSecure: true,
		});
	});
});
