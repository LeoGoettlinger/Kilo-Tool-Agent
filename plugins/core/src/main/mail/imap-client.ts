import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import {
	buildRawMailMessage,
	validateMailAttachments,
	type MailAttachment,
	type MailDraft,
	type MailMessage,
} from "./client";

export interface ImapMailSettings {
	readonly email: string;
	readonly username: string;
	readonly password: string;
	readonly imapHost: string;
	readonly imapPort: number;
	readonly smtpHost: string;
	readonly smtpPort: number;
	readonly imapSecure: boolean;
	readonly smtpSecure: boolean;
}

export interface ImapMailClientDependencies {
	readonly imapFactory?: () => ImapFlow;
	readonly smtpFactory?: () => ReturnType<typeof nodemailer.createTransport>;
}

const MAX_SOURCE_BYTES = 1_000_000;
const MAX_BODY_CHARS = 200_000;
const asAddress = (address?: { name?: string | undefined; address?: string | undefined } | null) =>
	address?.name && address.address
		? `${address.name} <${address.address}>`
		: (address?.address ?? "");
const asIsoDate = (value?: Date | string | null) =>
	value instanceof Date ? value.toISOString() : (value ?? "");
const errorForUser = (cause: unknown) => {
	const message = cause instanceof Error ? cause.message : "connection failed";
	if (/auth|login|password|credential/i.test(message))
		return new Error(
			"The mail server rejected the account credentials. Check the username and app password.",
		);
	return new Error(`Could not connect to the configured mail server: ${message.slice(0, 240)}`);
};

/** Generic standards-based IMAP/SMTP integration for providers without a first-party REST API. */
export class ImapMailClient {
	readonly #imapFactory: () => ImapFlow;
	readonly #smtpFactory: () => ReturnType<typeof nodemailer.createTransport>;

	constructor(
		readonly settings: ImapMailSettings,
		dependencies: ImapMailClientDependencies = {},
	) {
		this.#imapFactory = dependencies.imapFactory ?? (() => this.#defaultImap());
		this.#smtpFactory = dependencies.smtpFactory ?? (() => this.#defaultSmtp());
	}

	#defaultImap() {
		return new ImapFlow({
			host: this.settings.imapHost,
			port: this.settings.imapPort,
			secure: this.settings.imapSecure,
			doSTARTTLS: !this.settings.imapSecure,
			auth: { user: this.settings.username, pass: this.settings.password },
			logger: false,
			socketTimeout: 30_000,
			tls: { rejectUnauthorized: true },
		});
	}

	#createImap() {
		return this.#imapFactory();
	}

	#defaultSmtp() {
		return nodemailer.createTransport({
			host: this.settings.smtpHost,
			port: this.settings.smtpPort,
			secure: this.settings.smtpSecure,
			requireTLS: !this.settings.smtpSecure,
			auth: { user: this.settings.username, pass: this.settings.password },
			connectionTimeout: 20_000,
			greetingTimeout: 15_000,
			socketTimeout: 30_000,
			tls: { rejectUnauthorized: true },
		});
	}

	#createSmtp() {
		return this.#smtpFactory();
	}

	async verify(): Promise<void> {
		const imap = this.#createImap();
		try {
			await imap.connect();
			await imap.mailboxOpen("INBOX", { readOnly: true });
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
		try {
			await this.#createSmtp().verify();
		} catch (error) {
			throw errorForUser(error);
		}
	}

	async search(query: string, limit = 10): Promise<MailMessage[]> {
		const imap = this.#createImap();
		try {
			await imap.connect();
			const lock = await imap.getMailboxLock("INBOX", { readOnly: true });
			try {
				const matches = await imap.search({ text: query }, { uid: true });
				if (!matches || matches.length === 0) return [];
				const uids = matches.slice(-Math.min(Math.max(limit, 1), 25)).reverse();
				const rows = await imap.fetchAll(
					uids.join(","),
					{ uid: true, envelope: true, internalDate: true, size: true },
					{ uid: true },
				);
				return rows.map((row) => ({
					id: String(row.uid),
					from: asAddress(row.envelope?.from?.[0]),
					to: (row.envelope?.to ?? []).map((item) => asAddress(item)).join(", "),
					subject: row.envelope?.subject ?? "",
					date: asIsoDate(row.internalDate) || asIsoDate(row.envelope?.date),
					snippet:
						row.size && row.size > MAX_SOURCE_BYTES
							? "[Large message; open it to read a bounded excerpt.]"
							: "",
				}));
			} finally {
				lock.release();
			}
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
	}

	async read(id: string): Promise<MailMessage> {
		if (!/^\d{1,20}$/.test(id)) throw new Error("Invalid IMAP message id.");
		const uid = Number(id);
		const imap = this.#createImap();
		try {
			await imap.connect();
			const lock = await imap.getMailboxLock("INBOX", { readOnly: true });
			try {
				const row = await imap.fetchOne(
					String(uid),
					{
						uid: true,
						envelope: true,
						internalDate: true,
						size: true,
						source: { maxLength: MAX_SOURCE_BYTES },
					},
					{ uid: true },
				);
				if (!row || !row.source) throw new Error("Message not found in INBOX.");
				if (row.size !== undefined && row.size > MAX_SOURCE_BYTES) {
					return {
						id: String(row.uid),
						from: asAddress(row.envelope?.from?.[0]),
						to: (row.envelope?.to ?? []).map((item) => asAddress(item)).join(", "),
						subject: row.envelope?.subject ?? "",
						date: asIsoDate(row.internalDate),
						snippet: "",
						body: "[Message exceeds the 1 MB reading limit.]",
					};
				}
				const parsed = await simpleParser(row.source, {
					maxHtmlLengthToParse: MAX_BODY_CHARS,
					skipImageLinks: true,
				});
				const text =
					parsed.text ||
					(typeof parsed.html === "string" ? parsed.html.replace(/<[^>]*>/g, " ") : "");
				const body = text.slice(0, MAX_BODY_CHARS);
				return {
					id: String(row.uid),
					from: parsed.from?.text ?? asAddress(row.envelope?.from?.[0]),
					to: Array.isArray(parsed.to)
						? parsed.to.map((address) => address.text).join(", ")
						: (parsed.to?.text ??
							(row.envelope?.to ?? []).map((item) => asAddress(item)).join(", ")),
					subject: parsed.subject ?? row.envelope?.subject ?? "",
					date: asIsoDate(parsed.date) || asIsoDate(row.internalDate),
					snippet: body.slice(0, 200),
					body:
						body.length < text.length || (row.size && row.size > MAX_SOURCE_BYTES)
							? `${body}\n[Message content truncated by Kilo.]`
							: body,
				};
			} finally {
				lock.release();
			}
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
	}

	async listDrafts(limit = 10): Promise<MailDraft[]> {
		const bounded = Math.max(1, Math.min(25, limit));
		const imap = this.#createImap();
		try {
			await imap.connect();
			const folders = await imap.list();
			const drafts =
				folders.find((folder) => folder.specialUse === "\\Drafts") ??
				folders.find((folder) => folder.path.toLowerCase() === "drafts");
			if (!drafts) throw new Error("The IMAP server does not advertise a Drafts folder.");
			const lock = await imap.getMailboxLock(drafts.path, { readOnly: true });
			try {
				const matches = await imap.search({ all: true }, { uid: true });
				if (!Array.isArray(matches) || matches.length === 0) return [];
				const uids = matches.slice(-bounded).reverse();
				const rows = await imap.fetchAll(
					uids.join(","),
					{ uid: true, envelope: true },
					{ uid: true },
				);
				return rows.map((row) => ({
					draftId: String(row.uid),
					subject: row.envelope?.subject ?? "",
					to: (row.envelope?.to ?? []).map((item) => asAddress(item)).join(", "),
				}));
			} finally {
				lock.release();
			}
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
	}

	async updateDraft(input: {
		draftId: string;
		to?: string | undefined;
		subject: string;
		body: string;
		attachments?: readonly MailAttachment[] | undefined;
	}): Promise<{ draftId: string }> {
		if (!/^\d{1,20}$/.test(input.draftId)) throw new Error("Invalid IMAP draft id.");
		if (input.to && (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.to) || input.to.length > 320))
			throw new Error("Enter one valid recipient email address.");
		if (input.subject.length > 998 || input.body.length > 100_000)
			throw new Error("Draft content exceeds the allowed size.");
		validateMailAttachments(input.attachments ?? []);
		const raw = buildRawMailMessage({ ...input, from: this.settings.email });
		const imap = this.#createImap();
		try {
			await imap.connect();
			const folders = await imap.list();
			const drafts =
				folders.find((folder) => folder.specialUse === "\\\\Drafts") ??
				folders.find((folder) => folder.path.toLowerCase() === "drafts");
			if (!drafts) throw new Error("The IMAP server does not advertise a Drafts folder.");
			const appended = await imap.append(drafts.path, Buffer.from(raw, "utf8"), ["\\\\Draft"]);
			if (!appended) throw new Error("The IMAP server did not save the updated draft.");
			const lock = await imap.getMailboxLock(drafts.path);
			try {
				await imap.messageDelete(input.draftId, { uid: true });
			} finally {
				lock.release();
			}
			return { draftId: String(appended.uid ?? appended.uidValidity ?? "saved") };
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
	}

	async deleteDraft(draftId: string): Promise<{ deleted: true }> {
		if (!/^\d{1,20}$/.test(draftId)) throw new Error("Invalid IMAP draft id.");
		const imap = this.#createImap();
		try {
			await imap.connect();
			const folders = await imap.list();
			const drafts =
				folders.find((folder) => folder.specialUse === "\\\\Drafts") ??
				folders.find((folder) => folder.path.toLowerCase() === "drafts");
			if (!drafts) throw new Error("The IMAP server does not advertise a Drafts folder.");
			const lock = await imap.getMailboxLock(drafts.path);
			try {
				await imap.messageDelete(draftId, { uid: true });
			} finally {
				lock.release();
			}
			return { deleted: true };
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
	}

	async saveDraft(input: {
		to?: string | undefined;
		subject: string;
		body: string;
		attachments?: readonly MailAttachment[] | undefined;
	}): Promise<{ draftId: string }> {
		if (input.to && (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.to) || input.to.length > 320))
			throw new Error("Enter one valid recipient email address.");
		if (input.subject.length > 998 || input.body.length > 100_000)
			throw new Error("Draft content exceeds the allowed size.");
		validateMailAttachments(input.attachments ?? []);
		const raw = buildRawMailMessage({ ...input, from: this.settings.email });
		const imap = this.#createImap();
		try {
			await imap.connect();
			const folders = await imap.list();
			const drafts =
				folders.find((folder) => folder.specialUse === "\\Drafts") ??
				folders.find((folder) => folder.path.toLowerCase() === "drafts");
			if (!drafts) throw new Error("The IMAP server does not advertise a Drafts folder.");
			const result = await imap.append(drafts.path, Buffer.from(raw, "utf8"), ["\\Draft"]);
			if (!result) throw new Error("The IMAP server did not save the draft.");
			return { draftId: String(result.uid ?? result.uidValidity ?? "saved") };
		} catch (error) {
			throw errorForUser(error);
		} finally {
			if (imap.usable) await imap.logout().catch(() => {});
		}
	}

	async send(input: {
		to: string;
		subject: string;
		body: string;
		attachments?: { filename: string; mimeType: string; contentBase64: string }[] | undefined;
	}): Promise<{ sent: true }> {
		if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.to) || input.to.length > 320)
			throw new Error("Enter one valid recipient email address.");
		if (!input.subject.trim() || input.subject.length > 998 || input.body.length > 100_000)
			throw new Error("Invalid subject or message body.");
		const attachments = input.attachments ?? [];
		validateMailAttachments(attachments);
		try {
			await this.#createSmtp().sendMail({
				from: this.settings.email,
				to: input.to,
				subject: input.subject.replace(/[\r\n]/g, " "),
				text: input.body,
				attachments: (input.attachments ?? []).map((file) => ({
					filename: file.filename,
					contentType: file.mimeType,
					content: Buffer.from(file.contentBase64, "base64"),
				})),
			});
			return { sent: true };
		} catch (error) {
			throw errorForUser(error);
		}
	}
}
