import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { MailProvider } from "../../contracts/mail";

const REDIRECT_TIMEOUT_MS = 180_000;
const random = (size = 32) => randomBytes(size).toString("base64url");
const base64url = (value: Buffer) => value.toString("base64url");

export interface OAuthTokens {
	readonly access_token: string;
	readonly refresh_token?: string | undefined;
	readonly expires_in?: number | undefined;
}

function endpoints(
	provider: MailProvider,
	clientId: string,
	redirectUri: string,
	challenge: string,
) {
	const state = random(24);
	const authorizeUrl = new URL(
		provider === "google"
			? "https://accounts.google.com/o/oauth2/v2/auth"
			: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
	);
	authorizeUrl.search = new URLSearchParams({
		client_id: clientId,
		response_type: "code",
		redirect_uri: redirectUri,
		response_mode: "query",
		scope:
			provider === "google"
				? "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.compose"
				: "openid email offline_access https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read",
		state,
		code_challenge: challenge,
		code_challenge_method: "S256",
		...(provider === "google" ? { access_type: "offline", prompt: "consent" } : {}),
	}).toString();
	return { state, authorizeUrl: authorizeUrl.toString() };
}

/** Starts a loopback OAuth authorization-code + PKCE flow for an installed desktop application. */
export async function authorizeMailAccount(
	provider: MailProvider,
	clientId: string,
	openExternal: (url: string) => Promise<boolean>,
): Promise<OAuthTokens> {
	if (!clientId.trim() || clientId.length > 512)
		throw new Error("Enter a valid OAuth application client ID.");
	const verifier = random(64);
	const challenge = base64url(createHash("sha256").update(verifier).digest());
	const server = createServer();
	server.maxHeadersCount = 32;
	server.requestTimeout = 10_000;
	server.headersTimeout = 10_000;
	server.keepAliveTimeout = 1_000;
	server.listen(0, "127.0.0.1");
	await new Promise<void>((resolve, reject) => {
		server.once("listening", resolve);
		server.once("error", reject);
	});
	const address = server.address();
	if (!address || typeof address === "string")
		throw new Error("Could not start the local OAuth callback.");
	const redirectUri = `http://127.0.0.1:${address.port}/oauth/callback`;
	const { state, authorizeUrl } = endpoints(provider, clientId.trim(), redirectUri, challenge);
	let resolveTokens!: (value: OAuthTokens) => void;
	let rejectTokens!: (error: Error) => void;
	const result = new Promise<OAuthTokens>((resolve, reject) => {
		resolveTokens = resolve;
		rejectTokens = reject;
	});
	const timer = setTimeout(
		() => rejectTokens(new Error("Email sign-in timed out. Please try again.")),
		REDIRECT_TIMEOUT_MS,
	);
	let callbackHandled = false;
	server.on("request", (request, response) => {
		const callback = new URL(request.url ?? "/", redirectUri);
		if (request.method !== "GET" || callback.pathname !== "/oauth/callback") {
			response.writeHead(404).end("Not found");
			return;
		}
		if (callbackHandled) {
			response.writeHead(409).end("Sign-in callback already received.");
			return;
		}
		const receivedState = callback.searchParams.get("state") ?? "";
		const expected = Buffer.from(state);
		const received = Buffer.from(receivedState);
		if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
			response
				.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
				.end("Invalid sign-in state. You can close this window.");
			rejectTokens(new Error("Email sign-in state validation failed."));
			return;
		}
		callbackHandled = true;
		const providerError = callback.searchParams.get("error");
		if (providerError) {
			response
				.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
				.end("Sign-in was not completed. You can close this window.");
			rejectTokens(new Error("The email provider did not complete sign-in."));
			return;
		}
		const code = callback.searchParams.get("code");
		if (!code) {
			response.writeHead(400).end("Missing authorization code.");
			rejectTokens(new Error("The email provider did not return an authorization code."));
			return;
		}
		void exchange(provider, clientId.trim(), redirectUri, code, verifier).then(
			(tokens) => {
				response.writeHead(200, {
					"Content-Type": "text/html; charset=utf-8",
					"Cache-Control": "no-store",
					"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
				});
				response.end(
					"<!doctype html><meta charset=utf-8><title>Kilo email connected</title><p>Sign-in complete. You can close this tab and return to Kilo Desktop.</p>",
				);
				resolveTokens(tokens);
			},
			() => {
				response.writeHead(400, {
					"Content-Type": "text/html; charset=utf-8",
					"Cache-Control": "no-store",
					"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
				});
				response.end(
					"<!doctype html><meta charset=utf-8><title>Sign-in failed</title><p>Token exchange failed. Return to Kilo Desktop and check your OAuth app settings.</p>",
				);
				rejectTokens(
					new Error(
						"Could not exchange the authorization code. Check your OAuth app setup and try again.",
					),
				);
			},
		);
	});
	try {
		if (!(await openExternal(authorizeUrl)))
			throw new Error("Could not open the provider sign-in page.");
		return await result;
	} finally {
		clearTimeout(timer);
		server.close();
	}
}

async function exchange(
	provider: MailProvider,
	clientId: string,
	redirectUri: string,
	code: string,
	verifier: string,
): Promise<OAuthTokens> {
	const endpoint =
		provider === "google"
			? "https://oauth2.googleapis.com/token"
			: "https://login.microsoftonline.com/common/oauth2/v2.0/token";
	const response = await fetch(endpoint, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: clientId,
			grant_type: "authorization_code",
			code,
			redirect_uri: redirectUri,
			code_verifier: verifier,
		}),
		signal: AbortSignal.timeout(30_000),
	});
	if (!response.ok) throw new Error(`OAuth token exchange failed (${response.status}).`);
	const tokens = (await response.json()) as OAuthTokens;
	if (!tokens.access_token) throw new Error("Provider returned no access token.");
	return tokens;
}
