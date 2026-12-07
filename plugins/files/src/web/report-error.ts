import type { DomainObjectHandle } from "@kilo-desktop/kernel";
import type { Notifications } from "@kilo-desktop/plugin-shell/contracts";

/** Toasts a failed action; the toast itself failing is dropped. */
export function toastError(
	notifications: DomainObjectHandle<typeof Notifications> | null | undefined,
	title: string,
	error: unknown,
): void {
	void notifications?.methods
		.toast({
			level: "error",
			title,
			description: error instanceof Error ? error.message : "Something went wrong.",
		})
		.catch(() => undefined);
}
