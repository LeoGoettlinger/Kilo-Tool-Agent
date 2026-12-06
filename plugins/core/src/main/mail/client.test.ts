import { describe, expect, it, vi } from "vitest";

import { MailClient } from "./client";

function client(provider: "google" | "microsoft", response: unknown) {
	const request = vi
		.fn<typeof fetch>()
		.mockResolvedValue(new Response(JSON.stringify(response), { status: 200 }));
	return {
		mail: new MailClient({ provider, accessToken: async () => "secret", fetch: request }),
		request,
	};
}

describe("MailClient", () => {
	it("searches Gmail and returns message headers without exposing the token", async () => {
		const { mail, request } = client("google", { messages: [{ id: "m1" }] });
		// list + metadata lookup
		request
			.mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: "m1" }] })))
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "m1",
						snippet: "Preview",
						payload: { headers: [{ name: "Subject", value: "Hello" }] },
					}),
				),
			);
		const result = await mail.search("from:alice@example.com");
		expect(result[0]).toMatchObject({ id: "m1", subject: "Hello", snippet: "Preview" });
		expect(new Headers(request.mock.calls[0]?.[1]?.headers).get("authorization")).toBe(
			"Bearer secret",
		);
	});

	it("reads Microsoft message content", async () => {
		const { mail } = client("microsoft", {
			id: "m2",
			subject: "Hi",
			bodyPreview: "short",
			body: { contentType: "html", content: "<p>full body</p><script>ignore me</script>" },
		});
		expect(await mail.read("m2")).toMatchObject({ id: "m2", subject: "Hi", body: "full body" });
	});

	it("sends plain text mail through Gmail's official API", async () => {
		const { mail, request } = client("google", { id: "sent" });
		await expect(
			mail.send({ to: "a@example.com", subject: "Hello", body: "Text" }),
		).resolves.toEqual({ sent: true });
		expect(request.mock.calls[0]?.[0]).toContain("/messages/send");
	});

	it("sends validated attachments through Gmail MIME encoding", async () => {
		const { mail, request } = client("google", { id: "sent" });
		await mail.send({
			to: "a@example.com",
			subject: "File",
			body: "Attached",
			attachments: [{ filename: "hello.txt", mimeType: "text/plain", contentBase64: "SGVsbG8=" }],
		});
		const payload = JSON.parse(String(request.mock.calls[0]?.[1]?.body)) as { raw: string };
		const decoded = Buffer.from(payload.raw, "base64url").toString("utf8");
		expect(decoded).toContain('filename="hello.txt"');
		expect(decoded).toContain("SGVsbG8=");
	});

	it("sends file attachments with the Microsoft Graph fileAttachment shape", async () => {
		const { mail, request } = client("microsoft", {});
		await mail.send({
			to: "a@example.com",
			subject: "File",
			body: "Attached",
			attachments: [{ filename: "hello.txt", mimeType: "text/plain", contentBase64: "SGVsbG8=" }],
		});
		const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body)) as {
			message: { attachments: { name: string; contentBytes: string }[] };
		};
		expect(body.message.attachments[0]).toMatchObject({
			name: "hello.txt",
			contentBytes: "SGVsbG8=",
		});
	});

	it("rejects unsafe attachment filenames", async () => {
		const { mail, request } = client("google", {});
		await expect(
			mail.send({
				to: "a@example.com",
				subject: "Hi",
				body: "x",
				attachments: [{ filename: "../secret", mimeType: "text/plain", contentBase64: "eA==" }],
			}),
		).rejects.toThrow("Invalid attachments");
		expect(request).not.toHaveBeenCalled();
	});

	it("lists Gmail drafts and returns only draft headers", async () => {
		const { mail, request } = client("google", {});
		request
			.mockResolvedValueOnce(new Response(JSON.stringify({ drafts: [{ id: "draft-1" }] })))
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "draft-1",
						message: {
							id: "message-1",
							payload: {
								headers: [
									{ name: "Subject", value: "Later" },
									{ name: "To", value: "a@example.com" },
								],
							},
						},
					}),
				),
			);
		await expect(mail.listDrafts()).resolves.toEqual([
			{ draftId: "draft-1", subject: "Later", to: "a@example.com" },
		]);
	});

	it("lists Microsoft Graph drafts", async () => {
		const { mail } = client("microsoft", {
			value: [
				{
					id: "draft-2",
					subject: "Later",
					toRecipients: [{ emailAddress: { address: "a@example.com" } }],
				},
			],
		});
		await expect(mail.listDrafts()).resolves.toEqual([
			{ draftId: "draft-2", subject: "Later", to: "a@example.com" },
		]);
	});

	it("updates and deletes Gmail drafts through the drafts API", async () => {
		const { mail, request } = client("google", { id: "draft-1" });
		await expect(
			mail.updateDraft({ draftId: "draft-1", subject: "Updated", body: "New body" }),
		).resolves.toEqual({ draftId: "draft-1" });
		expect(request.mock.calls[0]?.[1]?.method).toBe("PUT");
		request.mockResolvedValueOnce(new Response(null, { status: 204 }));
		await expect(mail.deleteDraft("draft-1")).resolves.toEqual({ deleted: true });
		expect(request.mock.calls[1]?.[0]).toContain("/drafts/draft-1");
		expect(request.mock.calls[1]?.[1]?.method).toBe("DELETE");
	});

	it("updates Outlook drafts and adds file attachments through Graph", async () => {
		const { mail, request } = client("microsoft", { id: "draft-2" });
		request
			.mockReset()
			.mockResolvedValueOnce(new Response(JSON.stringify({ id: "draft-2" })))
			.mockResolvedValueOnce(new Response(JSON.stringify({ id: "attachment-1" }), { status: 201 }));
		await expect(
			mail.updateDraft({
				draftId: "draft-2",
				subject: "Updated",
				body: "New body",
				attachments: [{ filename: "note.txt", mimeType: "text/plain", contentBase64: "SGVsbG8=" }],
			}),
		).resolves.toEqual({ draftId: "draft-2" });
		expect(request.mock.calls[0]?.[1]?.method).toBe("PATCH");
		expect(request.mock.calls[1]?.[0]).toContain("/messages/draft-2/attachments");
		expect(request.mock.calls[1]?.[1]?.method).toBe("POST");
		expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toMatchObject({
			name: "note.txt",
			contentBytes: "SGVsbG8=",
		});
	});

	it("saves a Gmail draft without an empty recipient header", async () => {
		const { mail, request } = client("google", {
			id: "draft-message",
			message: { id: "message-1" },
		});
		await expect(
			mail.saveDraft({
				subject: "Later",
				body: "Save this",
				attachments: [{ filename: "note.txt", mimeType: "text/plain", contentBase64: "SGVsbG8=" }],
			}),
		).resolves.toEqual({ draftId: "draft-message" });
		const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body)) as {
			message: { raw: string };
		};
		const raw = Buffer.from(body.message.raw, "base64url").toString("utf8");
		expect(raw).not.toContain("To:");
		expect(raw).toContain("Subject: Later");
		expect(raw).toContain('filename="note.txt"');
	});

	it("saves a Microsoft draft without sending it", async () => {
		const { mail, request } = client("microsoft", { id: "draft-1" });
		await expect(
			mail.saveDraft({
				to: "a@example.com",
				subject: "Draft",
				body: "Later",
				attachments: [{ filename: "note.txt", mimeType: "text/plain", contentBase64: "SGVsbG8=" }],
			}),
		).resolves.toEqual({ draftId: "draft-1" });
		expect(request.mock.calls[0]?.[0]).toContain("/me/messages");
		const payload = JSON.parse(String(request.mock.calls[0]?.[1]?.body)) as {
			attachments: { name: string; contentBytes: string }[];
		};
		expect(payload.attachments[0]).toMatchObject({ name: "note.txt", contentBytes: "SGVsbG8=" });
	});

	it("accepts Microsoft Graph's empty 202 response after sendMail", async () => {
		const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
		const mail = new MailClient({
			provider: "microsoft",
			accessToken: async () => "secret",
			fetch: request,
		});
		await expect(
			mail.send({ to: "a@example.com", subject: "Hello", body: "Text" }),
		).resolves.toEqual({ sent: true });
	});

	it("rejects invalid recipients before contacting a provider", async () => {
		const { mail, request } = client("microsoft", {});
		await expect(mail.send({ to: "bad", subject: "Hi", body: "Text" })).rejects.toThrow(
			"recipient",
		);
		expect(request).not.toHaveBeenCalled();
	});

	it("does not leak provider response contents in errors", async () => {
		const request = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response("token leaked", { status: 401 }));
		const mail = new MailClient({
			provider: "google",
			accessToken: async () => "secret",
			fetch: request,
		});
		await expect(mail.search("test")).rejects.toThrow("401");
		await expect(mail.search("test")).rejects.not.toThrow("token leaked");
	});
});
