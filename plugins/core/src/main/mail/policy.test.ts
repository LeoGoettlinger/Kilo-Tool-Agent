import { describe, expect, it } from "vitest";

import { mailSendApproval } from "./policy";

describe("mailSendApproval", () => {
	it("maps read-only to a deny", () =>
		expect(mailSendApproval("read-only")).toMatchObject({ reject: expect.any(String) }));
	it("asks for confirmation in the recommended mode", () =>
		expect(mailSendApproval("approve-every-action")).toMatchObject({ ask: expect.any(String) }));
	it("allows sending in automatic mode for new chats", () =>
		expect(mailSendApproval("automatic")).toBe("proceed"));
});
