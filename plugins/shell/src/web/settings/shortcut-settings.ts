import { useEffect } from "react";

import { KernelCommand } from "@kilo-desktop/kernel";
import { useKernel, type RendererKernel } from "@kilo-desktop/kernel/web";

import { Setting, SettingsSection, ShortcutsPanel } from "../../contracts";
import { claimedCommandKeys } from "../shared/shortcuts/shortcuts-panels";

const SHORTCUTS_SECTION = "kilo.shell/keyboard-shortcuts";

/** The `kilo.shell/setting` id for a command's row on the Shortcuts page. */
function shortcutSettingId(commandKey: string): string {
	return `shortcut.${commandKey.replace("/", ":")}`;
}

export function shortcutSettingKey(commandKey: string): string {
	return `kilo.shell/${shortcutSettingId(commandKey)}`;
}

/**
 * One searchable setting per command row on the Shortcuts page, so searching
 * "new tab" finds its row even when the command's `when` context is currently
 * false, while commands claimed by a `ShortcutsPanel` (which have no row of
 * their own) are left out.
 */
function registerShortcutSettings(kernel: RendererKernel): () => void {
	const sdk = kernel.sdkFor("kilo.shell");
	const added = new Map<string, { readonly remove: () => void }>();
	let disposed = false;
	const clear = () => {
		for (const handle of added.values()) handle.remove();
		added.clear();
	};
	const sync = () => {
		if (disposed) return;
		const hasSection = sdk.extensions
			.list(SettingsSection)
			.some((section) => section.key === SHORTCUTS_SECTION);
		if (!hasSection) {
			clear();
			return;
		}
		const claimed = claimedCommandKeys(sdk.extensions.list(ShortcutsPanel));
		const commands = kernel.commands
			.declared()
			.filter((command) => command.metadata.keybinding !== undefined && !claimed.has(command.key));
		const wanted = new Set<string>(commands.map((command) => command.key));
		for (const [key, handle] of added) {
			if (wanted.has(key)) continue;
			handle.remove();
			added.delete(key);
		}
		for (const command of commands) {
			if (added.has(command.key)) continue;
			added.set(
				command.key,
				sdk.extensions.add(Setting, {
					id: shortcutSettingId(command.key),
					title: command.metadata.title,
					section: SHORTCUTS_SECTION,
					keywords: ["shortcut", "keybinding", "keys", command.metadata.category ?? ""].filter(
						Boolean,
					),
					secondary: true,
				}),
			);
		}
	};
	sync();
	const offExtensions = kernel.extensions.subscribe((pointId) => {
		if (
			pointId === KernelCommand.id ||
			pointId === ShortcutsPanel.id ||
			pointId === SettingsSection.id
		) {
			sync();
		}
	});
	const offContext = sdk.context.subscribe(sync);
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		offExtensions();
		offContext();
		clear();
	};
	const offDispose = sdk.onDispose(dispose);
	return () => {
		offDispose();
		dispose();
	};
}

/** Keeps searchable shortcut settings synced with the window's declared shortcut rows. */
export function ShortcutSettingsBridge() {
	const kernel = useKernel();
	useEffect(() => registerShortcutSettings(kernel), [kernel]);
	return null;
}
