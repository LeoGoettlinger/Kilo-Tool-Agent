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
