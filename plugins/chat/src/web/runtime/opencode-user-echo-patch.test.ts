import {
	createOpenCodeThreadState,
	projectOpenCodeThreadMessages,
	reduceOpenCodeThreadState,
	type OpenCodeThreadState,
} from "@assistant-ui/react-opencode";
import { describe, expect, it } from "vitest";

/*
 * User message echo in the pnpm patch (plugins/chat/patches/
 * @assistant-ui__react-opencode@0.2.17.patch): the server echoes a sent
 * message one part at a time, its text before its files. Until a kind of part
 * has arrived, the sent copy stands in for it, so an image prompt keeps its
 * image (and its height) throughout instead of the transcript jumping.
 */

const IMAGE = "data:image/png;base64,iVBORw0KGgo=";
const CREATED = 1_000;

const sentWithImage = (): OpenCodeThreadState =>
	reduceOpenCodeThreadState(createOpenCodeThreadState("ses_1"), {
		type: "local.message.queued",
		pending: {
			clientId: "c1",
			sessionId: "ses_1",
			createdAt: CREATED,
			parts: [
				{ type: "text", text: "what is this?" },
				{ type: "image", image: IMAGE, filename: "shot.png" },
			],
			contentText: "what is this?",
			status: "pending",
		},
	} as never);

const echo = (state: OpenCodeThreadState, events: readonly unknown[]) =>
	events.reduce<OpenCodeThreadState>(
		(current, event) => reduceOpenCodeThreadState(current, event as never),
		state,
	);

const messageUpdated = {
	type: "message.updated",
	info: { id: "msg_1", role: "user", sessionID: "ses_1", time: { created: CREATED } },
};
const textPart = {
	type: "part.updated",
	messageId: "msg_1",
	part: {
		id: "prt_1",
		sessionID: "ses_1",
		messageID: "msg_1",
		type: "text",
		text: "what is this?",
	},
};
const filePart = {
	type: "part.updated",
	messageId: "msg_1",
	part: {
		id: "prt_2",
		sessionID: "ses_1",
		messageID: "msg_1",
		type: "file",
		mime: "image/png",
		filename: "shot.png",
		url: IMAGE,
	},
};

const projectedUser = (state: OpenCodeThreadState) => {
	const [message] = projectOpenCodeThreadMessages(state);
	return { content: message?.content, attachments: message?.attachments?.length };
};

describe("user message echo", () => {
	it("keeps the sent image while only the echo's text has arrived", () => {
		const state = echo(sentWithImage(), [messageUpdated, textPart]);

		expect(projectedUser(state)).toEqual({
			content: [{ type: "text", text: "what is this?" }],
			attachments: 1,
		});
	});

	it("keeps the sent text while only the echo's file has arrived", () => {
		const state = echo(sentWithImage(), [messageUpdated, filePart]);

		expect(projectedUser(state)).toEqual({
			content: [{ type: "text", text: "what is this?" }],
			attachments: 1,
		});
	});

	it("shows the server's parts once the whole echo has arrived", () => {
		const state = echo(sentWithImage(), [messageUpdated, textPart, filePart]);
		const [message] = projectOpenCodeThreadMessages(state);

		expect(message?.attachments).toEqual([expect.objectContaining({ id: "prt_2" })]);
	});
});
