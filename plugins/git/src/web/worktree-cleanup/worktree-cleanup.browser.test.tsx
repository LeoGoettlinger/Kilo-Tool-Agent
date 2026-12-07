import { useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { RenderContribution, useExtensions } from "@kilo-desktop/kernel/web";
import {
	CleanupSection,
	SESSION_CLEANUP_FLAG,
	type CleanupSectionDraft,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import { WorktreeCleanup } from "../../contracts";
import { bootGitHost } from "../../test/git-host";

function WorktreesCleanupHost() {
	const sections = useExtensions(CleanupSection).filter(
		(section) => section.implementation !== undefined,
	);
	const draftRef = useRef<CleanupSectionDraft | null>(null);
	const [summary, setSummary] = useState({ dirty: false, valid: true });

	const form = {
		setDraft: (draft: CleanupSectionDraft | null) => {
			draftRef.current = draft;
			const dirty = draft?.dirty ?? false;
			const valid = draft?.valid ?? true;
			setSummary((current) =>
				current.dirty === dirty && current.valid === valid ? current : { dirty, valid },
			);
		},
	};

	return (
		<div>
			{sections.map((section) => (
				<section key={section.key} data-qa-id={`section-${section.key}`}>
					<h2>{section.metadata.title}</h2>
					<RenderContribution contribution={section} props={{ form }} />
				</section>
			))}
			{summary.dirty ? (
				<div data-qa-id="cleanup-save-bar">
					<button
						type="button"
						data-qa-id="cleanup-discard"
						onClick={() => draftRef.current?.discard()}
					>
						Discard
					</button>
					<button
						type="button"
						data-qa-id="cleanup-save"
						disabled={!summary.valid}
						onClick={() => void draftRef.current?.save()}
					>
						Save changes
					</button>
				</div>
			) : null}
		</div>
	);
}

const mergedSwitch = () => page.getByTestId("worktree-cleanup-delete-merged");
const inactiveSwitch = () => page.getByTestId("worktree-cleanup-delete-inactive");
const inactiveDays = () => page.getByTestId("worktree-cleanup-inactive-days");
const archivedSwitch = () => page.getByTestId("worktree-cleanup-delete-archived");
const archivedDays = () => page.getByTestId("worktree-cleanup-archived-days");
const onSessionDeleteSwitch = () => page.getByTestId("worktree-cleanup-delete-on-session-delete");
const saveBar = () => page.getByTestId("cleanup-save-bar");
const saveButton = () => page.getByTestId("cleanup-save");
const discardButton = () => page.getByTestId("cleanup-discard");

describe("Settings → Cleanup → Worktrees", () => {
	it("hides the Worktrees section when the session-cleanup flag is off", async () => {
		const host = await bootGitHost({ desktop: true });
		host.render(<WorktreesCleanupHost />);

		await expect.element(page.getByTestId("worktree-cleanup-settings")).not.toBeInTheDocument();
	});

	it("shows the Worktrees section on desktop with all rules off by default", async () => {
		const host = await bootGitHost({ desktop: true, flags: { [SESSION_CLEANUP_FLAG]: true } });
		host.render(<WorktreesCleanupHost />);

		await expect.element(page.getByText("Worktrees", { exact: true })).toBeVisible();
		await expect.element(page.getByTestId("worktree-cleanup-settings")).toBeVisible();
		await expect.element(mergedSwitch()).not.toBeChecked();
		await expect.element(inactiveSwitch()).not.toBeChecked();
		await expect.element(archivedSwitch()).not.toBeChecked();
		await expect.element(onSessionDeleteSwitch()).not.toBeChecked();
		await expect.element(inactiveDays()).not.toBeInTheDocument();
		await expect.element(archivedDays()).not.toBeInTheDocument();
		await expect.element(saveBar()).not.toBeInTheDocument();
		for (const key of [
			"kilo.git/worktree-delete-merged",
			"kilo.git/worktree-delete-on-session-delete",
			"kilo.git/worktree-delete-archived",
			"kilo.git/worktree-delete-inactive",
		]) {
			expect(document.querySelector(`[data-setting="${CSS.escape(key)}"]`)).not.toBeNull();
		}
	});

	it("stages all edits locally, blocks save on invalid days, and saves everything together", async () => {
		const host = await bootGitHost({ desktop: true, flags: { [SESSION_CLEANUP_FLAG]: true } });
		host.render(<WorktreesCleanupHost />);

		await mergedSwitch().click();
		await expect.element(saveBar()).toBeVisible();
		await expect.element(mergedSwitch()).toBeChecked();

		await inactiveSwitch().click();
		await expect.element(inactiveDays()).toBeVisible();
		await expect.element(inactiveDays()).toHaveValue(7);
		await inactiveDays().fill("0");
		await expect
			.element(page.getByText("Enter a whole number of days from 1 to 365."))
			.toBeVisible();
		await expect.element(saveButton()).toBeDisabled();

		await inactiveDays().fill("14");
		await expect.element(saveButton()).toBeEnabled();

		await archivedSwitch().click();
		await expect.element(archivedDays()).toBeVisible();
		await expect.element(archivedDays()).toHaveValue(7);
		await archivedDays().fill("0");

		await onSessionDeleteSwitch().click();
		await expect.element(onSessionDeleteSwitch()).toBeChecked();

		// Nothing persisted before clicking Save.
		expect(host.main.kernelSdk.domainObjects.get(WorktreeCleanup)!.getState().deleteMerged).toBe(
			false,
		);

		await saveButton().click();
		await expect.element(saveBar()).not.toBeInTheDocument();

		await expect
			.poll(() => host.main.kernelSdk.domainObjects.get(WorktreeCleanup)!.getState())
			.toEqual({
				deleteMerged: true,
				deleteInactive: true,
				inactiveDays: 14,
				deleteArchived: true,
				archivedDays: 0,
				deleteOnSessionDelete: true,
			});
	});

	it("discards staged edits without persisting", async () => {
		const host = await bootGitHost({ desktop: true, flags: { [SESSION_CLEANUP_FLAG]: true } });
		host.render(<WorktreesCleanupHost />);

		await mergedSwitch().click();
		await inactiveSwitch().click();
		await expect.element(saveBar()).toBeVisible();

		await discardButton().click();
		await expect.element(saveBar()).not.toBeInTheDocument();
		await expect.element(mergedSwitch()).not.toBeChecked();
		await expect.element(inactiveDays()).not.toBeInTheDocument();
		expect(host.main.kernelSdk.domainObjects.get(WorktreeCleanup)!.getState().deleteMerged).toBe(
			false,
		);
	});
});
