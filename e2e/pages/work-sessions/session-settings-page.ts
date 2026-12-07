import {
	click,
	expectElementToBeEnabled,
	expectElementToBeHidden,
	expectElementToBeVisible,
	expectElementToContainText,
	expectElementToHaveAttribute,
	expectElementToHaveValue,
	getLocatorByTestId,
} from "@anaconda/playwright-utils";

/**
 * Settings → Cleanup (kilo.work-sessions + kilo.git): the Sessions section
 * (automatic archive/delete rules) and Worktrees section (automatic worktree cleanup).
 */
export class SessionSettingsPage {
	private readonly page = () => getLocatorByTestId("cleanup-settings");
	private readonly sessionsSection = () => getLocatorByTestId("session-cleanup-settings");
	private readonly worktreesSection = () => getLocatorByTestId("worktree-cleanup-settings");
	private readonly rule = (key: string) =>
		getLocatorByTestId(`session-cleanup-rule-${key.replace("/", "-")}`);
	private readonly ruleOption = (key: string, action: "off" | "archive" | "delete") =>
		getLocatorByTestId(`session-cleanup-rule-${key.replace("/", "-")}-${action}`);
	private readonly inactive = () => this.rule("kilo.work-sessions/inactive");
	private readonly merged = () => this.rule("kilo.git/pull-request-merged");
	private readonly closed = () => this.rule("kilo.git/pull-request-closed");
	private readonly keepWithPullRequest = () => this.rule("kilo.git/pull-request-keep");
	private readonly days = () => getLocatorByTestId("session-cleanup-inactive-days");
	private readonly deleteMergedWorktrees = () =>
		getLocatorByTestId("worktree-cleanup-delete-merged");
	private readonly deleteInactiveWorktrees = () =>
		getLocatorByTestId("worktree-cleanup-delete-inactive");
	private readonly inactiveWorktreeDays = () =>
		getLocatorByTestId("worktree-cleanup-inactive-days");
	private readonly deleteArchivedWorktrees = () =>
		getLocatorByTestId("worktree-cleanup-delete-archived");
	private readonly archivedWorktreeDays = () =>
		getLocatorByTestId("worktree-cleanup-archived-days");
	private readonly deleteWorktreeOnSessionDelete = () =>
		getLocatorByTestId("worktree-cleanup-delete-on-session-delete");

	async open(): Promise<void> {
		await click(getLocatorByTestId("settings-section-cleanup"));
		await expectElementToBeVisible(
			this.page(),
			"Cleanup settings should open from the settings navigation",
		);
		await expectElementToBeVisible(
			this.sessionsSection(),
			"Sessions section should show on Cleanup settings",
		);
		await expectElementToBeVisible(
			this.worktreesSection(),
			"Worktrees section should show on Cleanup settings",
		);
		await expectElementToBeEnabled(this.inactive(), "Cleanup settings should finish loading");
	}

	async verifyDefaults(): Promise<void> {
		await expectElementToContainText(this.inactive(), "Off", {
			message: "Inactive sessions should default to Off",
		});
		await expectElementToContainText(this.merged(), "Off", {
			message: "Merged pull request sessions should default to Off",
		});
		await expectElementToContainText(this.closed(), "Off", {
			message: "Closed pull request sessions should default to Off",
		});
		await expectElementToBeHidden(
			this.days(),
			"The days field should be hidden while inactive cleanup is off",
		);
		await expectElementToHaveAttribute(this.deleteMergedWorktrees(), "aria-checked", "false", {
			message: "Deleting merged worktrees should be off by default",
		});
		await expectElementToHaveAttribute(this.deleteInactiveWorktrees(), "aria-checked", "false", {
			message: "Deleting inactive worktrees should be off by default",
		});
		await expectElementToHaveAttribute(this.deleteArchivedWorktrees(), "aria-checked", "false", {
			message: "Deleting archived sessions' worktrees should be off by default",
		});
		await expectElementToHaveAttribute(
			this.deleteWorktreeOnSessionDelete(),
			"aria-checked",
			"false",
			{
				message: "Deleting worktree on session delete should be off by default",
			},
		);
	}

	async setInactiveAction(action: "off" | "archive" | "delete"): Promise<void> {
		const label = action === "off" ? "Off" : action === "delete" ? "Delete" : "Archive";
		await click(this.inactive());
		await click(this.ruleOption("kilo.work-sessions/inactive", action));
		await expectElementToContainText(this.inactive(), label, {
			message: `Inactive sessions action should be ${label}`,
		});
		if (action === "off") {
			await expectElementToBeHidden(
				this.days(),
				"The days field should hide when inactive cleanup is off",
			);
			await expectElementToBeHidden(
				this.keepWithPullRequest(),
				"The pull request rule should hide when inactive cleanup is off",
			);
		} else {
			await expectElementToBeVisible(
				this.days(),
				"The days field should show when inactive cleanup is active",
			);
			await expectElementToBeVisible(
				this.keepWithPullRequest(),
				"The pull request rule should show when inactive cleanup is active",
			);
		}
	}

	async setDeleteInactiveWorktrees(on: boolean): Promise<void> {
		await click(this.deleteInactiveWorktrees());
		await expectElementToHaveAttribute(this.deleteInactiveWorktrees(), "aria-checked", String(on), {
			message: `Deleting inactive worktrees should be ${on ? "on" : "off"}`,
		});
		if (on) {
			await expectElementToBeVisible(
				this.inactiveWorktreeDays(),
				"The inactive worktree days field should show when enabled",
			);
			await expectElementToHaveValue(this.inactiveWorktreeDays(), "7", {
				message: "Inactive worktrees should default to 7 days",
			});
		} else {
			await expectElementToBeHidden(
				this.inactiveWorktreeDays(),
				"The inactive worktree days field should hide when disabled",
			);
		}
	}

	async setDeleteArchivedWorktrees(on: boolean): Promise<void> {
		await click(this.deleteArchivedWorktrees());
		await expectElementToHaveAttribute(this.deleteArchivedWorktrees(), "aria-checked", String(on), {
			message: `Deleting archived sessions' worktrees should be ${on ? "on" : "off"}`,
		});
		if (on) {
			await expectElementToBeVisible(
				this.archivedWorktreeDays(),
				"The archived worktree days field should show when enabled",
			);
			await expectElementToHaveValue(this.archivedWorktreeDays(), "7", {
				message: "Archived sessions' worktrees should default to 7 days",
			});
		} else {
			await expectElementToBeHidden(
				this.archivedWorktreeDays(),
				"The archived worktree days field should hide when disabled",
			);
		}
	}
}
