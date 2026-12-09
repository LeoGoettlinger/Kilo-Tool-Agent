import { z } from "zod";

/**
 * Typed failures the managed (UTS) account wire can report. The legacy CLI has
 * none of these envelopes, so every path here stays dormant for it.
 */

/** The failure reasons the CLI's managed account wire can name. */
export const ManagedAccountFailure = z.enum([
	"already_signed_in",
	"account_busy",
	"cancelled",
	"denied",
	"expired",
	"inactive",
	"invalid_request",
	"revocation_pending",
	"store_unavailable",
	"unavailable",
	"sign_in_progress",
	"not_available_in_this_mode",
	"rate_limited",
]);

/** The narrow managed status the CLI reports on auth-status; unknown shapes are not trusted. */
export const ManagedAccountState = z.discriminatedUnion("state", [
	z.object({ state: z.literal("pending") }),
	z.object({ state: z.literal("signed_out") }),
	z.object({ state: z.literal("signed_in"), displayName: z.string() }),
	z.object({
		state: z.literal("failed"),
		reason: ManagedAccountFailure,
		retryAfterSeconds: z.number().int().min(1).max(600).optional(),
	}),
]);
export type ManagedAccountStatus = z.output<typeof ManagedAccountState>;

/** The CLI's own bound for a rate-limit interval. */
export const MAX_RETRY_AFTER_SECONDS = 600;
/** Used when the managed wire says rate-limited without naming an interval. */
export const DEFAULT_RETRY_AFTER_SECONDS = 60;

export const SIGN_OUT_RETRY_MESSAGE = "Sign-out didn’t finish; retry";

function boundedSeconds(seconds: number): number {
	return Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(1, Math.floor(seconds)));
}

/** The managed sign-in admission refused this attempt for a bounded interval. */
export class ManagedRateLimited extends Error {
	readonly retryAfterSeconds: number;

	constructor(seconds: number) {
		super("Too many sign-in attempts.");
		this.name = "ManagedRateLimited";
		this.retryAfterSeconds = boundedSeconds(seconds);
	}

	get userMessage(): string {
		return `Too many sign-in attempts. Try again in ${this.retryAfterSeconds} seconds.`;
	}
}

/** The managed sign-out failed; the account keeps whatever state the CLI reports. */
export class ManagedSignOutFailed extends Error {
	readonly reason: string;

	constructor(reason: string) {
		super("Sign-out did not finish.");
		this.name = "ManagedSignOutFailed";
		this.reason = reason;
	}
}
