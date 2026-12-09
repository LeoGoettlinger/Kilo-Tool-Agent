import { describe, expect, it } from "vitest";

import { chatErrorHint, displayChatError, isKiloSignInError, messageErrorText } from "./chat-error";

describe("displayChatError", () => {
	it("is empty without a message", () => {
		expect(displayChatError(undefined)).toBe("");
	});

	it("names Kilo Gateway's sign-in and sign-up errors", () => {
		expect(displayChatError('Error: {"error":{"code":"PAID_MODEL_AUTH_REQUIRED"}}')).toBe(
			"You need to connect to Kilo to use this model",
		);
		expect(displayChatError('{"error_type":"promotion_model_limit_reached"}')).toBe(
			"You need to sign up for Kilo to keep going",
		);
		expect(displayChatError("You need to sign in to use this model")).toBe(
			"You need to connect to Kilo to use this model",
		);
		expect(displayChatError("PROMOTION_MODEL_LIMIT_REACHED: wait")).toBe(
			"You need to sign up for Kilo to keep going",
		);
	});

	it("says the person was signed out only for Kilo Gateway's own message", () => {
		expect(displayChatError("Your authentication token is invalid. Please sign in again.")).toBe(
			"You've been signed out of Kilo",
		);
		// Another provider can return Kilo's error code too; only the Gateway's message means the sign-in.
		expect(
			displayChatError('{"error":{"code":"INVALID_TOKEN","message":"Please sign in again."}}'),
		).toBe("Please sign in again.");
		// Not a sign-in prompt to retry: until the account notices, it still reads signed in.
		expect(isKiloSignInError("Your authentication token is invalid. Please sign in again.")).toBe(
			false,
		);
	});

	it("says the person was signed out when Kilo refused to list its models", () => {
		// The CLI's error for a turn on a Kilo model after it started with a refused sign-in.
		const refused =
			"Model not found: kilo/kilo-auto/free. Failed to load the Kilo model catalog (HTTP 401). Check your connection and credentials.";
		expect(displayChatError(refused)).toBe("You've been signed out of Kilo");
		expect(chatErrorHint(refused)).toBe("Sign in again, then resend your message.");
		expect(
			displayChatError("Failed to load the Kilo model catalog (HTTP 503). Check your connection."),
		).toBe("Failed to load the Kilo model catalog (HTTP 503). Check your connection.");
	});

	it("tells a signed-out person to resend once signed in again, and nobody else", () => {
		expect(chatErrorHint("Your authentication token is invalid. Please sign in again.")).toBe(
			"Sign in again, then resend your message.",
		);
		expect(chatErrorHint('{"error":{"code":"PAID_MODEL_AUTH_REQUIRED"}}')).toBeUndefined();
		expect(chatErrorHint("Rate limited")).toBeUndefined();
		expect(chatErrorHint(undefined)).toBeUndefined();
	});

	it("unwraps an embedded JSON message", () => {
		expect(displayChatError('Request failed {"error":{"message":"Rate limited"}}')).toBe(
			"Rate limited",
		);
		expect(displayChatError('{"message":"Bad request"}')).toBe("Bad request");
	});

	it("drops the error's name and stack from a thrown error's text", () => {
		expect(
			displayChatError(
				"ProviderModelNotFoundError: Model not found: kilo/kilo-auto/free.\n    at <anonymous> (src/provider.ts:12:3)\n    at run (src/loop.ts:4:1)",
			),
		).toBe("Model not found: kilo/kilo-auto/free.");
	});

	it("keeps any other message as it is", () => {
		expect(displayChatError("Something broke")).toBe("Something broke");
		expect(displayChatError("Not { json }")).toBe("Not { json }");
		expect(displayChatError("[1, 2]{")).toBe("[1, 2]{");
	});
});

describe("messageErrorText", () => {
	it("reads only messages that ended in an error", () => {
		expect(messageErrorText(undefined)).toBeUndefined();
		expect(messageErrorText({ type: "incomplete", reason: "cancelled" })).toBeUndefined();
		expect(messageErrorText({ type: "incomplete", reason: "error" })).toBeUndefined();
	});

	it("turns the error into text", () => {
		expect(messageErrorText({ type: "incomplete", reason: "error", error: "Boom" })).toBe("Boom");
		expect(
			messageErrorText({ type: "incomplete", reason: "error", error: { message: "Oops" } }),
		).toBe("Oops");
		expect(messageErrorText({ type: "incomplete", reason: "error", error: 42 })).toBe("42");
	});
});
