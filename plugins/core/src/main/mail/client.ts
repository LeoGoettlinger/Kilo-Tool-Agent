import { randomUUID } from "node:crypto";
/**
 * Provider-neutral, dependency-free mail operations for the native mail
 * integration. This module deliberately accepts tokens through a callback:
 * credentials must never be stored in plugin settings or returned to a
 * renderer. The adapter uses the providers' official HTTPS APIs.
 */
export type MailProvider = "google" | "microsoft";

export interface MailDraft {
	readonly draftId: string;
	readonly subject: string;
	readonly to: string;
}

export interface MailMessage {
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly subject: string;
	readonly date: string;
	readonly snippet: string;
	readonly body?: string;
}

export interface MailClientOptions {
	readonly provider: MailProvider;
	readonly accessToken: () => Promise<string | null>;
	readonly fetch?: typeof fetch;
}

interface GoogleMessageList {
	messages?: { id: string; threadId: string }[];
}
interface GooglePart {
	mimeType?: string;
	body?: { data?: string };
	parts?: GooglePart[];
}
interface GoogleMessage {
	id: string;
	internalDate?: string;
	sizeEstimate?: number;
	snippet?: string;
	payload?: GooglePart & { headers?: { name: string; value: string }[] };
}
interface GraphMessage {
	id: string;
	subject?: string;
	receivedDateTime?: string;
	bodyPreview?: string;
	from?: { emailAddress?: { address?: string } };
	toRecipients?: { emailAddress?: { address?: string } }[];
	body?: { content?: string; contentType?: string };
}

export interface MailAttachment {
	readonly filename: string;
	readonly mimeType: string;
	readonly contentBase64: string;
}

const MAX_BODY_CHARS = 200_000;
export function validateMailAttachments(files: readonly MailAttachment[]): void {
	if (
		files.length > 10 ||
		files.some(
			(file) =>
				!file.filename ||
				file.filename.length > 255 ||
				/[\r\n/\\]/.test(file.filename) ||
				file.filename.includes('"') ||
				!/^[-\w.+]+\/[-\w.+]+$/.test(file.mimeType) ||
				!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
					file.contentBase64,
				),
		)
	)
		throw new Error(
			"Invalid attachments. Use up to 10 files with safe filenames and valid base64 content.",
		);
	if (files.reduce((total, file) => total + Buffer.byteLength(file.contentBase64), 0) > 3_000_000)
		throw new Error("Attachments exceed the 2 MB total limit.");
}

export function buildRawMailMessage(input: {
	from?: string | undefined;
	to?: string | undefined;
	subject: string;
	body: string;
	attachments?: readonly MailAttachment[] | undefined;
}): string {
	const files = input.attachments ?? [];
	validateMailAttachments(files);
	const headers = [
		...(input.from ? [`From: ${input.from}`] : []),
		...(input.to ? [`To: ${input.to}`] : []),
		`Subject: ${input.subject.replace(/[\r\n]/g, " ")}`,
		"MIME-Version: 1.0",
	];
	if (!files.length)
		return [...headers, "Content-Type: text/plain; charset=utf-8", "", input.body].join("\r\n");
	const boundary = `kilo_${randomUUID()}`;
	const lines = [
		...headers,
		`Content-Type: multipart/mixed; boundary="${boundary}"`,
		"",
		`--${boundary}`,
		"Content-Type: text/plain; charset=utf-8",
		"Content-Transfer-Encoding: 8bit",
		"",
		input.body,
	];
	for (const file of files)
		lines.push(
			`--${boundary}`,
			`Content-Type: ${file.mimeType}; name="${file.filename}"`,
			"Content-Transfer-Encoding: base64",
			`Content-Disposition: attachment; filename="${file.filename}"`,
			"",
			file.contentBase64.match(/.{1,76}/g)?.join("\r\n") ?? "",
		);
	lines.push(`--${boundary}--`, "");
	return lines.join("\r\n");
}

const boundBody = (body: string) =>
	body.length > MAX_BODY_CHARS
		? `${body.slice(0, MAX_BODY_CHARS)}\n[Message content truncated by Kilo.]`
		: body;

const headers = (token: string, json = false): HeadersInit => ({
	Authorization: `Bearer ${token}`,
	...(json ? { "Content-Type": "application/json" } : {}),
});

function decodeBase64Url(value: string): string {
	const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
	return Buffer.from(base64, "base64").toString("utf8");
}

function textFromHtml(value: string): string {
	return value
		.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, " ")
		.replace(/<\s*br\s*\/?\s*>|<\/\s*(p|div|li|tr)\s*>/gi, "\n")
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '\"')
		.replace(/&#39;|&apos;/gi, "'")
		.replace(/[ \t]+/g, " ")
		.trim();
}

function header(message: GoogleMessage, name: string): string {
	return (
		message.payload?.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())
			?.value ?? ""
	);
}

function googleBody(message: GoogleMessage): string {
	const walk = (parts: readonly GooglePart[], wanted: string): string | undefined => {
		for (const part of parts) {
			if (part.mimeType === wanted && part.body?.data) return decodeBase64Url(part.body.data);
			const nested = part.parts ? walk(part.parts, wanted) : undefined;
			if (nested) return nested;
		}
	};
	const root = message.payload;
	if (!root) return message.snippet ?? "";
	const parts = [root, ...(root.parts ?? [])];
	const plain = walk(parts, "text/plain");
	if (plain) return plain;
	const html = walk(parts, "text/html");
	return html ? textFromHtml(html) : (message.snippet ?? "");
}

export class MailClient {
	readonly #provider: MailProvider;
	readonly #accessToken: MailClientOptions["accessToken"];
	readonly #fetch: typeof fetch;

	constructor(options: MailClientOptions) {
		this.#provider = options.provider;
		this.#accessToken = options.accessToken;
		this.#fetch = options.fetch ?? fetch;
	}

	async #request<T>(url: string, init?: RequestInit): Promise<T> {
		const token = await this.#accessToken();
		if (!token) throw new Error("Mail account is not connected or its authorization has expired.");
		const requestHeaders = new Headers(headers(token, init?.body !== undefined));
		new Headers(init?.headers).forEach((value, key) => requestHeaders.set(key, value));
		const response = await this.#fetch(url, {
			...init,
			headers: requestHeaders,
			signal: init?.signal ?? AbortSignal.timeout(30_000),
		});
		if (!response.ok) {
			// Never include request headers or response bodies: providers can echo sensitive data.
			throw new Error(
				`Mail provider request failed (${response.status}). Reconnect the account if authorization expired.`,
			);
		}
		if (response.status === 204 || response.status === 202) return undefined as T;
		return response.json() as Promise<T>;
	}

	/** Verifies that the bearer token is valid for this provider and mail API. */
	async verify(): Promise<string | null> {
		if (this.#provider === "google") {
			const profile = await this.#request<{ emailAddress?: string }>(
				"https://gmail.googleapis.com/gmail/v1/users/me/profile",
			);
			return profile.emailAddress?.toLowerCase() ?? null;
		}
		const profile = await this.#request<{ mail?: string | null; userPrincipalName?: string }>(
			"https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName",
		);
		return (profile.mail ?? profile.userPrincipalName ?? "").toLowerCase() || null;
	}

	async search(query: string, limit = 10): Promise<MailMessage[]> {
		const bounded = Math.max(1, Math.min(25, limit));
		if (this.#provider === "google") {
			const list = await this.#request<GoogleMessageList>(
				`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=${bounded}`,
			);
			return Promise.all(
				(list.messages ?? []).slice(0, bounded).map(({ id }) => this.#googleMessage(id, false)),
			);
		}
		const url = `https://graph.microsoft.com/v1.0/me/messages?$search=${encodeURIComponent(`\"${query.replace(/[\"\\]/g, "")}\"`)}&$top=${bounded}&$select=id,subject,from,toRecipients,receivedDateTime,bodyPreview`;
		const result = await this.#request<{ value?: GraphMessage[] }>(url, {
			headers: { ConsistencyLevel: "eventual" },
		});
		return (result.value ?? []).map((item) => this.#graphMessage(item));
	}

	async read(id: string): Promise<MailMessage> {
		if (!id || id.length > 1024) throw new Error("Invalid message id.");
		if (this.#provider === "google") return this.#googleMessage(id, true);
		const item = await this.#request<GraphMessage>(
			`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(id)}?$select=id,subject,from,toRecipients,receivedDateTime,bodyPreview,body`,
		);
		return this.#graphMessage(item, true);
	}

	async #googleMessage(id: string, body: boolean): Promise<MailMessage> {
		const item = await this.#request<GoogleMessage>(
			`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=${body ? "full" : "metadata"}&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
		);
		return {
			id,
			from: header(item, "From"),
			to: header(item, "To"),
			subject: header(item, "Subject"),
			date:
				header(item, "Date") ||
				(item.internalDate ? new Date(Number(item.internalDate)).toISOString() : ""),
			snippet: item.snippet ?? "",
			...(body
				? {
						body:
							item.sizeEstimate !== undefined && item.sizeEstimate > 1_000_000
								? "[Message exceeds the 1 MB reading limit. Use a provider search to narrow it.]"
								: boundBody(googleBody(item)),
					}
				: {}),
		};
	}

	#graphMessage(item: GraphMessage, body = false): MailMessage {
		return {
			id: item.id,
			from: item.from?.emailAddress?.address ?? "",
			to: item.toRecipients?.map((x) => x.emailAddress?.address ?? "").join(", ") ?? "",
			subject: item.subject ?? "",
			date: item.receivedDateTime ?? "",
			snippet: item.bodyPreview ?? "",
			...(body
				? {
						body:
							item.body?.contentType?.toLowerCase() === "html"
								? boundBody(textFromHtml(item.body.content ?? ""))
								: boundBody(item.body?.content ?? item.bodyPreview ?? ""),
					}
				: {}),
		};
	}

	async listDrafts(limit = 10): Promise<MailDraft[]> {
		const bounded = Math.max(1, Math.min(25, limit));
		if (this.#provider === "microsoft") {
			const result = await this.#request<{ value?: GraphMessage[] }>(
				`https://graph.microsoft.com/v1.0/me/mailFolders/drafts/messages?$top=${bounded}&$select=id,subject,toRecipients`,
			);
			return (result.value ?? []).map((item) => ({
				draftId: item.id,
				subject: item.subject ?? "",
				to:
					item.toRecipients?.map((recipient) => recipient.emailAddress?.address ?? "").join(", ") ??
					"",
			}));
		}
		const result = await this.#request<{ drafts?: { id: string }[] }>(
			`https://gmail.googleapis.com/gmail/v1/users/me/drafts?maxResults=${bounded}`,
		);
		return Promise.all(
			(result.drafts ?? []).slice(0, bounded).map(async ({ id }) => {
				const draft = await this.#request<{ id: string; message?: GoogleMessage }>(
					`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(id)}?format=metadata&metadataHeaders=To&metadataHeaders=Subject`,
				);
				return {
					draftId: draft.id,
					subject: header(draft.message ?? { id: "" }, "Subject"),
					to: header(draft.message ?? { id: "" }, "To"),
				};
			}),
		);
	}

	async updateDraft(input: {
		draftId: string;
		to?: string | undefined;
		subject: string;
		body: string;
		attachments?: readonly MailAttachment[] | undefined;
	}): Promise<{ draftId: string }> {
		if (!input.draftId || input.draftId.length > 1024) throw new Error("Invalid draft id.");
		if (
			input.to &&
			(!/^[^\\s<>@]+@[^\\s<>@]+\\.[^\\s<>@]+$/.test(input.to) || input.to.length > 320)
		)
			throw new Error("Enter one valid recipient email address.");
		if (input.subject.length > 998 || input.body.length > 100_000)
			throw new Error("Draft content exceeds the allowed size.");
		validateMailAttachments(input.attachments ?? []);
		if (this.#provider === "microsoft") {
			const saved = await this.#request<{ id?: string }>(
				`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(input.draftId)}`,
				{
					method: "PATCH",
					body: JSON.stringify({
						subject: input.subject,
						body: { contentType: "Text", content: input.body },
						...(input.to ? { toRecipients: [{ emailAddress: { address: input.to } }] } : {}),
					}),
				},
			);
			for (const file of input.attachments ?? [])
				await this.#request(
					`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(input.draftId)}/attachments`,
					{
						method: "POST",
						body: JSON.stringify({
							"@odata.type": "#microsoft.graph.fileAttachment",
							name: file.filename,
							contentType: file.mimeType,
							contentBytes: file.contentBase64,
						}),
					},
				);
			return { draftId: saved?.id ?? input.draftId };
		}
		const raw = buildRawMailMessage(input);
		const saved = await this.#request<{ id: string }>(
			`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(input.draftId)}`,
			{
				method: "PUT",
				body: JSON.stringify({ message: { raw: Buffer.from(raw, "utf8").toString("base64url") } }),
			},
		);
		return { draftId: saved.id };
	}

	async deleteDraft(draftId: string): Promise<{ deleted: true }> {
		if (!draftId || draftId.length > 1024) throw new Error("Invalid draft id.");
		const url =
			this.#provider === "microsoft"
				? `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(draftId)}`
				: `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(draftId)}`;
		await this.#request(url, { method: "DELETE" });
		return { deleted: true };
	}

	async saveDraft(input: {
		to?: string | undefined;
		subject: string;
		body: string;
		attachments?: readonly MailAttachment[] | undefined;
	}): Promise<{ draftId: string }> {
		if (input.to && (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.to) || input.to.length > 320))
			throw new Error("Enter one valid recipient email address.");
		validateMailAttachments(input.attachments ?? []);
		if (input.subject.length > 998 || input.body.length > 100_000)
			throw new Error("Draft content exceeds the allowed size.");
		if (this.#provider === "microsoft") {
			const saved = await this.#request<{ id: string }>(
				"https://graph.microsoft.com/v1.0/me/messages",
				{
					method: "POST",
					body: JSON.stringify({
						subject: input.subject,
						body: { contentType: "Text", content: input.body },
						...(input.to ? { toRecipients: [{ emailAddress: { address: input.to } }] } : {}),
						...(input.attachments?.length
							? {
									attachments: input.attachments.map((file) => ({
										"@odata.type": "#microsoft.graph.fileAttachment",
										name: file.filename,
										contentType: file.mimeType,
										contentBytes: file.contentBase64,
									})),
								}
							: {}),
					}),
				},
			);
			return { draftId: saved.id };
		}
		const raw = buildRawMailMessage(input);
		const saved = await this.#request<{ id: string }>(
			"https://gmail.googleapis.com/gmail/v1/users/me/drafts",
			{
				method: "POST",
				body: JSON.stringify({ message: { raw: Buffer.from(raw, "utf8").toString("base64url") } }),
			},
		);
		return { draftId: saved.id };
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
		const files = input.attachments ?? [];
		validateMailAttachments(files);
		if (this.#provider === "microsoft") {
			await this.#request("https://graph.microsoft.com/v1.0/me/sendMail", {
				method: "POST",
				body: JSON.stringify({
					message: {
						subject: input.subject,
						body: { contentType: "Text", content: input.body },
						toRecipients: [{ emailAddress: { address: input.to } }],
						...(files.length
							? {
									attachments: files.map((f) => ({
										"@odata.type": "#microsoft.graph.fileAttachment",
										name: f.filename,
										contentType: f.mimeType,
										contentBytes: f.contentBase64,
									})),
								}
							: {}),
					},
					saveToSentItems: true,
				}),
			});
			return { sent: true };
		}
		const raw = buildRawMailMessage(input);
		await this.#request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
			method: "POST",
			body: JSON.stringify({ raw: Buffer.from(raw, "utf8").toString("base64url") }),
		});
		return { sent: true };
	}
}
