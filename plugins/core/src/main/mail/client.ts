/**
 * Provider-neutral, dependency-free mail operations for the native mail
 * integration. This module deliberately accepts tokens through a callback:
 * credentials must never be stored in plugin settings or returned to a
 * renderer. The adapter uses the providers' official HTTPS APIs.
 */
export type MailProvider = "google" | "microsoft";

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

const MAX_BODY_CHARS = 200_000;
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

	async send(input: { to: string; subject: string; body: string }): Promise<{ sent: true }> {
		if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.to) || input.to.length > 320)
			throw new Error("Enter one valid recipient email address.");
		if (!input.subject.trim() || input.subject.length > 998 || input.body.length > 100_000)
			throw new Error("Invalid subject or message body.");
		if (this.#provider === "microsoft") {
			await this.#request("https://graph.microsoft.com/v1.0/me/sendMail", {
				method: "POST",
				body: JSON.stringify({
					message: {
						subject: input.subject,
						body: { contentType: "Text", content: input.body },
						toRecipients: [{ emailAddress: { address: input.to } }],
					},
					saveToSentItems: true,
				}),
			});
			return { sent: true };
		}
		const raw = [
			`To: ${input.to}`,
			`Subject: ${input.subject.replace(/[\r\n]/g, " ")}`,
			"MIME-Version: 1.0",
			"Content-Type: text/plain; charset=utf-8",
			"",
			input.body,
		].join("\r\n");
		const encoded = Buffer.from(raw, "utf8").toString("base64url");
		await this.#request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
			method: "POST",
			body: JSON.stringify({ raw: encoded }),
		});
		return { sent: true };
	}
}
