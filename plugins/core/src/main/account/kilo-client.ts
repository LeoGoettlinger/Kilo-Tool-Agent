import { createKiloClient } from "@kilocode/sdk/v2/client";

import type { KiloProfile, ServerConnection } from "../../contracts";
import { errorMessage, KiloUnauthorizedError, type KiloAccountClient } from "./account-service";
import {
	DEFAULT_RETRY_AFTER_SECONDS,
	ManagedAccountState,
	ManagedRateLimited,
	ManagedSignOutFailed,
} from "./managed-errors";

/** The HTTP status the SDK attaches to a failed request (`cause.status`). */
function statusOf(error: unknown): number | undefined {
	const cause = error instanceof Error ? error.cause : undefined;
	const status =
		typeof cause === "object" && cause !== null
			? (cause as { status?: unknown }).status
			: undefined;
	return typeof status === "number" ? status : undefined;
}

const KILO_PROVIDER = "kilo";
/** Kilo's device sign-in method for its own provider. */
const DEVICE_METHOD = 0;

function wireField(body: unknown, key: string): unknown {
	if (typeof body !== "object" || body === null) return undefined;
	return Reflect.has(body, key) ? Reflect.get(body, key) : undefined;
}

function managedReason(body: unknown): string | undefined {
	const root = wireField(body, "error");
	if (typeof root === "string") return root;
	const data = wireField(body, "data");
	const nested = wireField(data, "reason");
	if (typeof nested === "string") return nested;
	const nestedError = wireField(data, "error");
	return typeof nestedError === "string" ? nestedError : undefined;
}

function headerSeconds(value: string | null): number | undefined {
	if (value === null) return undefined;
	const trimmed = value.trim();
	if (/^\d+$/.test(trimmed)) return Number(trimmed);
	const at = Date.parse(trimmed);
	if (Number.isNaN(at)) return undefined;
	return Math.max(0, (at - Date.now()) / 1000);
}

function retryAfterSeconds(body: unknown, response: Response | undefined): number {
	const rootSeconds = wireField(body, "retryAfterSeconds");
	const nestedSeconds = wireField(wireField(body, "data"), "retryAfterSeconds");
	const bodySeconds = typeof rootSeconds === "number" ? rootSeconds : nestedSeconds;
	if (typeof bodySeconds === "number" && Number.isFinite(bodySeconds)) return bodySeconds;
	const header = headerSeconds(response?.headers.get("retry-after") ?? null);
	return header ?? DEFAULT_RETRY_AFTER_SECONDS;
}

/** The account API of a running Kilo server, through its SDK. */
export function createKiloAccountClient(connection: ServerConnection): KiloAccountClient {
	const directory = connection.globalDirectory;
	const authorization = `Basic ${Buffer.from(`${connection.username}:${connection.password}`).toString("base64")}`;
	const endpoint = (path: string) => new URL(path, connection.baseUrl).toString();
	const client = createKiloClient({
		baseUrl: connection.baseUrl,
		headers: { Authorization: authorization },
		directory,
	});
	const options = { throwOnError: true } as const;

	return {
		async authStatus() {
			const { data } = await client.kilo.authStatus({ directory }, options);
			const managedWire = "uts" in data && data.uts !== undefined;
			const parsed = managedWire ? ManagedAccountState.safeParse(data.uts) : undefined;
			const managed = parsed?.success === true ? parsed.data : undefined;
			return {
				authenticated: data.authenticated === true,
				oauth: data.type === "oauth",
				managedWire,
				...(managed === undefined ? {} : { managed }),
			};
		},
		async profile() {
			try {
				const { data } = await client.kilo.profile({ directory }, options);
				return data as KiloProfile;
			} catch (error) {
				if (statusOf(error) === 401)
					throw new KiloUnauthorizedError(errorMessage(error, "Unauthorized"));
				throw error;
			}
		},
		async authorize() {
			const result = await client.provider.oauth.authorize(
				{ providerID: KILO_PROVIDER, method: DEVICE_METHOD, directory },
				{ throwOnError: false },
			);
			if (!result.data) {
				if (managedReason(result.error) === "rate_limited") {
					throw new ManagedRateLimited(retryAfterSeconds(result.error, result.response));
				}
				throw result.error ?? new Error("Sign-in failed");
			}
			const data = result.data;
			const attemptID = "attemptID" in data ? data.attemptID : undefined;
			return {
				url: data.url,
				instructions: data.instructions,
				...(typeof attemptID === "string" && attemptID !== "" ? { attemptID } : {}),
			};
		},
		async callback(signal, attemptID) {
			if (attemptID === undefined) {
				await client.provider.oauth.callback(
					{ providerID: KILO_PROVIDER, method: DEVICE_METHOD, directory },
					{ ...options, signal },
				);
				return;
			}
			// A managed attempt echoes its id in the callback body; the generated SDK body
			// has no room for it, so this one request goes over the same loopback channel.
			const response = await fetch(
				endpoint(
					`/provider/${KILO_PROVIDER}/oauth/callback?directory=${encodeURIComponent(directory)}`,
				),
				{
					method: "POST",
					headers: { Authorization: authorization, "Content-Type": "application/json" },
					body: JSON.stringify({ method: DEVICE_METHOD, attemptID }),
					signal,
				},
			);
			if (!response.ok) {
				throw new Error(`Kilo did not complete the sign-in (HTTP ${response.status}).`);
			}
		},
		async cancel(attemptID) {
			const url = new URL(endpoint(`/provider/${KILO_PROVIDER}/oauth`));
			url.searchParams.set("attemptID", attemptID);
			const response = await fetch(url, {
				method: "DELETE",
				headers: { Authorization: authorization },
				signal: AbortSignal.timeout(10_000),
			});
			if (!response.ok) {
				throw new Error(`Kilo did not cancel the sign-in (HTTP ${response.status}).`);
			}
		},
		async signOut() {
			const result = await client.auth.remove(
				{ providerID: KILO_PROVIDER },
				{ throwOnError: false },
			);
			if (result.response?.ok) return;
			const reason = managedReason(result.error);
			if (typeof reason === "string") throw new ManagedSignOutFailed(reason);
			throw result.error ?? new Error("Kilo did not sign out.");
		},
		async setOrganization(organizationId) {
			await client.kilo.organization.set({ organizationId, directory }, options);
		},
		async dispose() {
			await client.global.dispose();
		},
	};
}
