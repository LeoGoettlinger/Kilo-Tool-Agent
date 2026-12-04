import { describe, expect, it, vi } from "vitest";
import type { ImapFlow } from "imapflow";
import type { Transporter } from "nodemailer";

import { ImapMailClient, type ImapMailSettings } from "./imap-client";

const settings: ImapMailSettings = {
	email: "me@example.com",
	username: "me@example.com",
	password: "secret-app-password",
	imapHost: "imap.example.com",
	imapPort: 993,
	smtpHost: "smtp.example.com",
	smtpPort: 465,
	imapSecure: true,
	smtpSecure: true,
};

function fakeImap(overrides: Record<string, unknown> = {}) {
	const imap = {
		usable: true,
		connect: vi.fn(async () => {}),
		mailboxOpen: vi.fn(async () => ({})),
		getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
		search: vi.fn(async () => [1]),
		fetchAll: vi.fn(async () => [
			{
				uid: 1,
				internalDate: new Date("2026-01-02T03:04:05.000Z"),
				envelope: {
					subject: "Hello",
					from: [{ address: "sender@example.com" }],
					to: [{ address: "me@example.com" }],
				},
			},
		]),
		fetchOne: vi.fn(async () => ({
			uid: 1,
			source: Buffer.from(
				"From: sender@example.com\r\nTo: me@example.com\r\nSubject: Hello\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nPlain text body",
			),
			envelope: {
				subject: "Hello",
				from: [{ address: "sender@example.com" }],
				to: [{ address: "me@example.com" }],
			},
		})),
		logout: vi.fn(async () => {}),
		...overrides,
	};
	return imap as unknown as ImapFlow;
}

function client(imap: ImapFlow = fakeImap()) {
	const smtp = {
		verify: vi.fn(async () => true),
		sendMail: vi.fn(async () => ({ messageId: "sent" })),
	};
	const mail = new ImapMailClient(settings, {
		imapFactory: () => imap,
		smtpFactory: () => smtp as unknown as Transporter,
	});
	return { mail, imap, smtp };
}

describe("ImapMailClient", () => {
	it("verifies both incoming and outgoing servers before connecting", async () => {
		const { mail, imap, smtp } = client();
		await mail.verify();
		expect(imap.connect).toHaveBeenCalledOnce();
		expect(imap.mailboxOpen).toHaveBeenCalledWith("INBOX", { readOnly: true });
		expect(smtp.verify).toHaveBeenCalledOnce();
	});

	it("searches INBOX with IMAP text search and returns bounded headers", async () => {
		const { mail, imap } = client();
		const result = await mail.search("invoice", 5);
		expect(imap.search).toHaveBeenCalledWith({ text: "invoice" }, { uid: true });
		expect(result[0]).toMatchObject({ id: "1", subject: "Hello", from: "sender@example.com" });
	});

	it("parses a message body without marking it read", async () => {
		const { mail, imap } = client();
		const result = await mail.read("1");
		expect(result).toMatchObject({ id: "1", subject: "Hello", body: "Plain text body" });
		expect(imap.getMailboxLock).toHaveBeenCalledWith("INBOX", { readOnly: true });
	});

	it("sends through authenticated SMTP after validating the recipient", async () => {
		const { mail, smtp } = client();
		await expect(
			mail.send({ to: "friend@example.com", subject: "Hello", body: "Text" }),
		).resolves.toEqual({ sent: true });
		expect(smtp.sendMail).toHaveBeenCalledWith(
			expect.objectContaining({ from: settings.email, to: "friend@example.com", text: "Text" }),
		);
	});

	it("refuses invalid message ids and recipient addresses", async () => {
		const { mail, imap, smtp } = client();
		await expect(mail.read("not-an-uid")).rejects.toThrow("Invalid IMAP message id");
		await expect(mail.send({ to: "invalid", subject: "Hello", body: "Text" })).rejects.toThrow(
			"recipient",
		);
		expect(imap.connect).not.toHaveBeenCalled();
		expect(smtp.sendMail).not.toHaveBeenCalled();
	});
});
