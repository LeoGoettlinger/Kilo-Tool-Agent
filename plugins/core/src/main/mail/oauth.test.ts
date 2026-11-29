import { afterEach, describe, expect, it, vi } from "vitest";

import { authorizeMailAccount } from "./oauth";

afterEach(() => vi.unstubAllGlobals());

describe("authorizeMailAccount", () => {
	it("uses loopback OAuth authorization code with PKCE and exchanges the code", async () => {
		const realFetch = globalThis.fetch;
		const tokenFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
			const body = new URLSearchParams(String(init?.body));
			expect(body.get("grant_type")).toBe("authorization_code");
			expect(body.get("code_verifier")).toBeTruthy();
			expect(body.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/);
			return new Response(
				JSON.stringify({
					access_token: "valid-access-token",
					refresh_token: "refresh",
					expires_in: 3600,
				}),
			);
		});
		vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) =>
			String(input).includes("/token") ? tokenFetch(input, init) : realFetch(input, init),
		);

		let callbackResponse: Response | undefined;
		const result = await authorizeMailAccount("google", "desktop-client-id", async (url) => {
			const authorize = new URL(url);
			expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
			const callback = new URL(authorize.searchParams.get("redirect_uri")!);
			callback.pathname = "/oauth/callback";
			callback.searchParams.set("state", authorize.searchParams.get("state")!);
			callback.searchParams.set("code", "authorization-code");
			callbackResponse = await realFetch(callback);
			return true;
		});

		expect(result).toMatchObject({ access_token: "valid-access-token", refresh_token: "refresh" });
		expect(callbackResponse?.status).toBe(200);
		expect(tokenFetch).toHaveBeenCalledOnce();
	});

	it("rejects a blank application client id", async () => {
		await expect(authorizeMailAccount("google", " ", async () => true)).rejects.toThrow(
			"client ID",
		);
	});
});
