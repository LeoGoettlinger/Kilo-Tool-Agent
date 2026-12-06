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
		messageDelete: vi.fn(async () => true),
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

	it("lists the newest headers from the IMAP Drafts folder", async () => {
		const imap = fakeImap({
			list: vi.fn(async () => [{ path: "Drafts", specialUse: "\\Drafts" }]),
			search: vi.fn(async () => [1]),
		});
		const { mail } = client(imap);
		await expect(mail.listDrafts()).resolves.toEqual([
			{ draftId: "1", subject: "Hello", to: "me@example.com" },
		]);
		expect(imap.getMailboxLock).toHaveBeenCalledWith("Drafts", { readOnly: true });
	});

	it("deletes an IMAP draft by UID from the Drafts mailbox", async () => {
		const imap = fakeImap({
			list: vi.fn(async () => [{ path: "Drafts", specialUse: "\\Drafts" }]),
		});
		const { mail } = client(imap);
		await expect(mail.deleteDraft("42")).resolves.toEqual({ deleted: true });
		expect(imap.getMailboxLock).toHaveBeenCalledWith("Drafts");
		expect(imap.messageDelete).toHaveBeenCalledWith("42", { uid: true });
	});

	it("replaces an IMAP draft by appending before deleting the old UID", async () => {
		const imap = fakeImap({
			list: vi.fn(async () => [{ path: "INBOX/Entwürfe", specialUse: "\\Drafts" }]),
			append: vi.fn(async () => ({ uid: 8 })),
		});
		const { mail } = client(imap);
		await expect(
			mail.updateDraft({ draftId: "1", subject: "Updated", body: "Text" }),
		).resolves.toEqual({ draftId: "8" });
		expect(imap.append).toHaveBeenCalledWith("INBOX/Entwürfe", expect.any(Buffer), ["\\Draft"]);
		expect(imap.messageDelete).toHaveBeenCalledWith("1", { uid: true });
	});

	it("rejects unsafe attachment names before contacting SMTP", async () => {
		const { mail, smtp } = client();
		await expect(
			mail.send({
				to: "friend@example.com",
				subject: "File",
				body: "Text",
				attachments: [
					{ filename: 'bad\\"name.txt', mimeType: "text/plain", contentBase64: "eA==" },
				],
			}),
		).rejects.toThrow("Invalid attachments");
		expect(smtp.sendMail).not.toHaveBeenCalled();
	});

	it("appends a message to the server-advertised IMAP Drafts folder", async () => {
		const imap = fakeImap({
			list: vi.fn(async () => [{ path: "INBOX.Drafts", specialUse: "\\Drafts" }]),
			append: vi.fn(async () => ({ uid: 42 })),
		});
		const { mail } = client(imap);
		await expect(
			mail.saveDraft({
				to: "friend@example.com",
				subject: "Later",
				body: "Draft body",
				attachments: [{ filename: "note.txt", mimeType: "text/plain", contentBase64: "SGVsbG8=" }],
			}),
		).resolves.toEqual({ draftId: "42" });
		expect(imap.append).toHaveBeenCalledWith("INBOX.Drafts", expect.any(Buffer), ["\\Draft"]);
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
