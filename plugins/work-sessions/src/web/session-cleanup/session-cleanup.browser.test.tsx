import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { definePlugin } from "@kilo-desktop/kernel";
import { testManifest } from "@kilo-desktop/kernel/testing";
import { Navigation } from "@kilo-desktop/plugin-shell/contracts";
import { expectSettingTargets } from "@kilo-desktop/plugin-shell/testing";

import {
	CleanupSection,
	INACTIVE_SESSION_CLEANUP_RULE,
	SESSION_CLEANUP_FLAG,
	SessionCleanupRule,
	type CleanupSectionProps,
} from "../../contracts";
import { renderWorkSessions, type GuestPlugin } from "../../testing";

const pullRequestRules: GuestPlugin = {
	manifest: testManifest("kilo.git", {
		requires: { "kilo.work-sessions/session-cleanup-rule": "optional" },
		contributes: {
			extensions: {
				"kilo.work-sessions/session-cleanup-rule": [
					{
						id: "pending",
						title: "Wait for pull requests",
						description: "Wait until pull request status is checked before cleaning up.",
						configurable: false,
					},
					{
						id: "merged",
						title: "When pull request is merged",
						defaultEnabled: false,
					},
					{
						id: "closed",
						title: "When pull request is closed",
						defaultEnabled: false,
					},
					{
						id: "keep",
						title: "Keep sessions with an open pull request",
						parent: INACTIVE_SESSION_CLEANUP_RULE,
					},
				],
			},
		},
	}),
	main: definePlugin({
		register(sdk) {
			for (const id of ["pending", "merged", "closed", "keep"]) {
				sdk.extensions.implement(SessionCleanupRule, id, { evaluate: () => null });
			}
		},
	}),
};

const ruleSelect = (key: string) =>
	page.getByTestId(`session-cleanup-rule-${key.replace("/", "-")}`);
const ruleOption = (key: string, action: "off" | "archive" | "delete") =>
	page.getByTestId(`session-cleanup-rule-${key.replace("/", "-")}-${action}`);
const toggle = (title: string) => page.getByRole("switch", { name: title });
const days = () => page.getByTestId("session-cleanup-inactive-days");
const saveBar = () => page.getByTestId("cleanup-save-bar");
const saveButton = () => page.getByTestId("cleanup-save");
const discardButton = () => page.getByTestId("cleanup-discard");

async function openCleanupSettings(options: Parameters<typeof renderWorkSessions>[0] = {}) {
	const rendered = await renderWorkSessions({
		guests: [pullRequestRules],
		flags: { [SESSION_CLEANUP_FLAG]: true, ...options.flags },
		...options,
	});
	await rendered.host.renderer.kernelSdk.domainObjects
		.get(Navigation)!
		.methods.openSettings({ section: "cleanup" });
	await expect.element(page.getByTestId("cleanup-settings")).toBeVisible();
	await expect.element(page.getByTestId("session-cleanup-settings")).toBeVisible();
	return rendered;
}

describe("Cleanup settings", () => {
	it("shows the Sessions section with every configurable rule defaulting to Off and hides the Save bar until edited", async () => {
		await openCleanupSettings();

		await expect
			.element(page.getByTestId("cleanup-section-kilo.work-sessions-sessions"))
			.toBeVisible();
		await expect.element(page.getByText("Sessions", { exact: true })).toBeVisible();
		await expect.element(ruleSelect(INACTIVE_SESSION_CLEANUP_RULE).getByText("Off")).toBeVisible();
		await expect.element(ruleSelect("kilo.git/merged").getByText("Off")).toBeVisible();
		await expect.element(ruleSelect("kilo.git/closed").getByText("Off")).toBeVisible();
		await expect.element(toggle("Keep sessions with an open pull request")).not.toBeInTheDocument();
		await expect.element(days()).not.toBeInTheDocument();
		await expect.element(saveBar()).not.toBeInTheDocument();
		await expect
			.element(page.getByTestId("session-cleanup-rule-kilo.git-pending"))
			.not.toBeInTheDocument();
	});

	it("stages multiple edits freely, validates days, and saves in one click with no modal when nothing matches", async () => {
		const { main } = await openCleanupSettings();

		await ruleSelect(INACTIVE_SESSION_CLEANUP_RULE).click();
		await ruleOption(INACTIVE_SESSION_CLEANUP_RULE, "archive").click();
		await expect.element(saveBar()).toBeVisible();
		await expect.element(page.getByText("Archive after")).toBeVisible();
		await expect.element(days()).toHaveValue(7);

		await ruleSelect(INACTIVE_SESSION_CLEANUP_RULE).click();
		await ruleOption(INACTIVE_SESSION_CLEANUP_RULE, "delete").click();
		await expect.element(page.getByText("Delete after")).toBeVisible();
		await toggle("Keep sessions with an open pull request").click();

		await days().fill("400");
		await expect
			.element(page.getByText("Enter a whole number of days from 1 to 365."))
			.toBeVisible();
		await expect.element(saveButton()).toBeDisabled();
		expect(main.sessionCleanup().state.inactiveDays).toBe(7);

		await days().fill("14");
		await expect.element(saveButton()).toBeEnabled();
		await saveButton().click();

		// When preview reports 0 matches, Save persists directly with no dialog.
		await expect.element(page.getByTestId("cleanup-save-confirm")).not.toBeInTheDocument();
		await expect.element(saveBar()).not.toBeInTheDocument();

		await expect
			.poll(() => main.sessionCleanup().state)
			.toEqual({
				rules: { [INACTIVE_SESSION_CLEANUP_RULE]: true, "kilo.git/keep": true },
				actions: { [INACTIVE_SESSION_CLEANUP_RULE]: "delete" },
				inactiveDays: 14,
			});
	});

	it("discards unsaved changes cleanly without persisting", async () => {
		const { main } = await openCleanupSettings();

		await ruleSelect("kilo.git/merged").click();
		await ruleOption("kilo.git/merged", "delete").click();
		await ruleSelect(INACTIVE_SESSION_CLEANUP_RULE).click();
		await ruleOption(INACTIVE_SESSION_CLEANUP_RULE, "archive").click();
		await expect.element(saveBar()).toBeVisible();

		await discardButton().click();
		await expect.element(saveBar()).not.toBeInTheDocument();
		await expect.element(days()).not.toBeInTheDocument();
		expect(main.sessionCleanup().state.actions).toEqual({});
	});

	it("coordinates a shared Save bar across Sessions and contributed sections, confirming once when existing items match", async () => {
		let savedWorktrees = false;
		const worktreesGuest: GuestPlugin = {
			manifest: testManifest("kilo.test-worktrees", {
				requires: { "kilo.work-sessions/cleanup-section": "optional" },
				contributes: {
					extensions: {
						"kilo.work-sessions/cleanup-section": [
							{
								id: "worktrees",
								title: "Worktrees",
								description: "Clean up unused worktrees.",
								priority: 50,
							},
						],
					},
				},
			}),
			web: definePlugin({
				register(sdk) {
					function FakeWorktrees({ form }: CleanupSectionProps) {
						const [dirty, setDirty] = useState(false);
						useEffect(() => () => form?.setDraft(null), [form]);
						const toggleDirty = () => {
							const next = !dirty;
							setDirty(next);
							form?.setDraft(
								next
									? {
											dirty: true,
											valid: true,
											previewDelete: async () => ({
												singular: "worktree",
												plural: "worktrees",
												count: 2,
											}),
											save: async () => {
												savedWorktrees = true;
												setDirty(false);
												form.setDraft(null);
											},
											discard: () => {
												setDirty(false);
												form.setDraft(null);
											},
										}
									: null,
							);
						};
						return (
							<button type="button" data-qa-id="test-worktrees-toggle" onClick={toggleDirty}>
								Worktree controls
							</button>
						);
					}
					sdk.extensions.implement(CleanupSection, "worktrees", FakeWorktrees);
				},
			}),
		};

		const { main } = await openCleanupSettings({ guests: [pullRequestRules, worktreesGuest] });

		const legends = Array.from(
			document.querySelectorAll("[data-slot='field-legend']"),
			(element) => element.textContent,
		);
		expect(legends).toEqual(["Sessions", "Worktrees"]);

		await ruleSelect("kilo.git/merged").click();
		await ruleOption("kilo.git/merged", "delete").click();
		await page.getByTestId("test-worktrees-toggle").click();
		await expect.element(saveBar()).toBeVisible();

		await saveButton().click();
		await expect.element(page.getByTestId("cleanup-save-confirm")).toBeVisible();
		await expect.element(page.getByText(/2 existing worktrees/)).toBeVisible();

		// Cancelling leaves both sections dirty and unsaved.
		await page.getByTestId("cleanup-save-cancel").click();
		expect(savedWorktrees).toBe(false);
		expect(main.sessionCleanup().state.actions["kilo.git/merged"]).toBeUndefined();

		// Accepting saves both sections together.
		await saveButton().click();
		await page.getByTestId("cleanup-save-accept").click();
		await expect.poll(() => savedWorktrees).toBe(true);
		await expect.poll(() => main.sessionCleanup().state.actions["kilo.git/merged"]).toBe("delete");
		await expect.element(saveBar()).not.toBeInTheDocument();
	});

	it("marks every contributed setting target for Settings search", async () => {
		const { host } = await openCleanupSettings();
		await expectSettingTargets(host.renderer, "kilo.work-sessions");
	});

	it("hides the Cleanup tab while the session-cleanup flag is off", async () => {
		const rendered = await renderWorkSessions({ guests: [pullRequestRules] });
		await rendered.host.renderer.kernelSdk.domainObjects.get(Navigation)!.methods.openSettings({});
		await expect.element(page.getByTestId("settings-section-cleanup")).not.toBeInTheDocument();
	});
});
