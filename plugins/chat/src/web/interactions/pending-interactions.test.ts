import { describe, expect, it } from "vitest";
import {
	createOpenCodeThreadState,
	type OpenCodePermissionRequest,
	type OpenCodeQuestionRequest,
	type OpenCodeThreadState,
} from "@assistant-ui/react-opencode";

import {
	collectPendingInteractions,
	resolveToolCallStatus,
	subagentOriginOf,
} from "./pending-interactions";

const permission = (id: string, sessionId: string, askedAt: number): OpenCodePermissionRequest => ({
	id,
	sessionId,
	permission: "bash",
	patterns: [],
	metadata: {},
	always: [],
	askedAt,
	raw: {} as OpenCodePermissionRequest["raw"],
});

const question = (id: string, sessionID: string, askedAt: number): OpenCodeQuestionRequest => ({
	id,
	sessionID,
	askedAt,
	questions: [],
});

const session = (
	sessionId: string,
	{
		permissions = [],
		questions = [],
		children = {},
		taskCalls = {},
	}: {
		permissions?: OpenCodePermissionRequest[];
		questions?: OpenCodeQuestionRequest[];
		children?: Record<string, OpenCodeThreadState>;
		taskCalls?: Record<string, string>;
	} = {},
): OpenCodeThreadState => {
	const base = createOpenCodeThreadState(sessionId);
	return {
		...base,
		messageOrder: ["message"],
		messagesById: {
			message: {
				id: "message",
				info: undefined,
				shadowParts: undefined,
				parts: Object.entries(taskCalls).map(
					([childSessionId, description]) =>
						({
							id: `task-${childSessionId}`,
							type: "tool",
							tool: "task",
							state: { input: { description }, metadata: { sessionId: childSessionId } },
						}) as never,
				),
			},
		},
		childSessionsById: children,
		interactions: {
			...base.interactions,
			permissions: {
				...base.interactions.permissions,
				pending: Object.fromEntries(permissions.map((request) => [request.id, request])),
			},
			questions: {
				...base.interactions.questions,
				pending: Object.fromEntries(questions.map((request) => [request.id, request])),
			},
		},
	};
};

describe("collectPendingInteractions", () => {
	const tree = () =>
		session("root", {
			permissions: [permission("root-permission", "root", 3)],
			taskCalls: { child: "Explore the repo" },
			children: {
				child: session("child", {
					permissions: [permission("child-permission", "child", 2)],
					taskCalls: { grandchild: "List scoped dirs" },
					children: {
						grandchild: session("grandchild", {
							questions: [question("grandchild-question", "grandchild", 1)],
						}),
					},
				}),
			},
		});

	it("collects the whole family oldest-first with subagent titles", () => {
		const interactions = collectPendingInteractions({ state: tree() });

		expect(interactions.rootSessionId).toBe("root");
		expect(interactions.permissions.map((request) => request.id)).toEqual([
			"child-permission",
			"root-permission",
		]);
		expect(interactions.questions.map((request) => request.id)).toEqual(["grandchild-question"]);
		expect(subagentOriginOf(interactions, "root")).toBeUndefined();
		expect(subagentOriginOf(interactions, "child")).toEqual({ title: "Explore the repo" });
		expect(subagentOriginOf(interactions, "grandchild")).toEqual({ title: "List scoped dirs" });
	});

	it("uses the runtime's own root prompts instead of the root state's records", () => {
		const own = { permissions: [permission("live-root", "root", 4)], questions: [] };
		const interactions = collectPendingInteractions({ state: tree(), own });

		expect(interactions.permissions.map((request) => request.id)).toEqual([
			"child-permission",
			"live-root",
		]);
	});

	it("narrows to one subagent's subtree", () => {
		const interactions = collectPendingInteractions({
			state: tree(),
			scopeSessionId: "child",
			own: { permissions: [permission("live-root", "root", 4)], questions: [] },
		});

		expect(interactions.permissions.map((request) => request.id)).toEqual(["child-permission"]);
		expect(interactions.questions.map((request) => request.id)).toEqual(["grandchild-question"]);
		expect(subagentOriginOf(interactions, "child")).toEqual({ title: "Explore the repo" });
	});

	it("returns nothing for an unknown scope or missing state", () => {
		expect(
			collectPendingInteractions({ state: tree(), scopeSessionId: "missing" }).permissions,
		).toEqual([]);
		expect(collectPendingInteractions({ state: undefined }).permissions).toEqual([]);
	});
});

describe("resolveToolCallStatus", () => {
	const requiresAction = { type: "requires-action", reason: "tool-calls" } as const;

	it("turns requires-action into running when no visible prompts exist", () => {
		expect(
			resolveToolCallStatus(requiresAction, "call-1", { permissions: [], questions: [] }),
		).toEqual({ type: "running" });
	});

	it("keeps requires-action only for the tool call that owns a visible prompt", () => {
		const forCallTwo: OpenCodePermissionRequest = {
			...permission("per-2", "root", 1),
			tool: { messageID: "msg-1", callID: "call-2" },
		};
		const interactions = { permissions: [forCallTwo], questions: [] };

		expect(resolveToolCallStatus(requiresAction, "call-1", interactions)).toEqual({
			type: "running",
		});
		expect(resolveToolCallStatus(requiresAction, "call-2", interactions)).toBe(requiresAction);
	});

	it("keeps requires-action when an unattributed prompt is on the active session, not on a subagent", () => {
		expect(
			resolveToolCallStatus(requiresAction, "call-1", {
				activeSessionId: "root",
				permissions: [permission("per-unscoped-root", "root", 1)],
				questions: [],
			}),
		).toBe(requiresAction);
		expect(
			resolveToolCallStatus(requiresAction, "call-1", {
				activeSessionId: "root",
				permissions: [permission("per-unscoped-child", "child", 1)],
				questions: [],
			}),
		).toEqual({ type: "running" });
		expect(resolveToolCallStatus(requiresAction, "call-1", null)).toBe(requiresAction);
	});

	it("leaves non-requires-action statuses untouched", () => {
		const complete = { type: "complete" } as const;
		expect(resolveToolCallStatus(complete, "call-1", { permissions: [], questions: [] })).toBe(
			complete,
		);
	});
});
