import { describe, expect, it, vi } from "vitest";

import type { Contribution } from "@kilo-desktop/kernel";

import {
	ResourceAction,
	shownResourceActions,
	type ResourceActionImplementation,
	type ResourceActionTarget,
} from "./resource-actions";

type Meta = { title: string; group: "open" | "chat" | "path" | "modify"; order?: number };

function contribution(
	id: string,
	metadata: Meta,
	implementation?: ResourceActionImplementation,
): Contribution<typeof ResourceAction> {
	return {
		key: `test.plugin/${id}`,
		pointId: ResourceAction.id,
		pluginId: "test.plugin",
		id,
		priority: 0,
		metadata: { order: 0, ...metadata },
		...(implementation ? { implementation } : {}),
		implementedRemotely: false,
		source: "manifest",
	};
}

const TARGET: ResourceActionTarget = {
	workSessionId: "wses_1",
	resources: [{ ref: { type: "kilo.work-sessions/file", id: "/app/a.ts" } }],
};

describe("shownResourceActions", () => {
	it("groups actions in menu order, ordered inside each group, leaving out empty groups", () => {
		const groups = shownResourceActions(
			[
				contribution(
					"copy-relative",
					{ title: "Copy relative", group: "path", order: 20 },
					{ run: vi.fn() },
				),
				contribution("copy", { title: "Copy", group: "path", order: 10 }, { run: vi.fn() }),
				contribution(
					"reveal",
					{ title: "Reveal", group: "open" },
					{ run: vi.fn(), title: () => "Show in Finder" },
				),
			],
			TARGET,
		);

		expect(
			groups.map(({ group, actions }) => [group, actions.map((action) => action.title)]),
		).toEqual([
			["open", ["Show in Finder"]],
			["path", ["Copy", "Copy relative"]],
		]);
	});

	it("leaves out actions that don't apply, have no choices, aren't bound here or throw", () => {
		const groups = shownResourceActions(
			[
				contribution(
					"never",
					{ title: "Never", group: "open" },
					{ run: vi.fn(), appliesTo: () => false },
				),
				contribution(
					"empty",
					{ title: "Empty", group: "open" },
					{ run: vi.fn(), choices: () => [] },
				),
				contribution("remote", { title: "Remote", group: "open" }),
				contribution(
					"broken",
					{ title: "Broken", group: "open" },
					{
						run: vi.fn(),
						appliesTo: () => {
							throw new Error("boom");
						},
					},
				),
				contribution("kept", { title: "Kept", group: "chat" }, { run: vi.fn() }),
			],
			TARGET,
		);

		expect(groups.flatMap(({ actions }) => actions.map((action) => action.id))).toEqual(["kept"]);
	});

	it("runs an action against the target with the picked choice", () => {
		const run = vi.fn();
		const [shown] = shownResourceActions(
			[
				contribution(
					"open-with",
					{ title: "Open with", group: "open" },
					{ run, choices: () => [{ id: "zed", title: "Zed" }] },
				),
			],
			TARGET,
		);
		const action = shown!.actions[0]!;

		expect(action.choices).toEqual([{ id: "zed", title: "Zed" }]);
		void action.run("zed");
		expect(run).toHaveBeenCalledWith(TARGET, "zed");
	});
});
