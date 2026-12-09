export const isMac = (platform: string) => /Mac|iPhone|iPad/i.test(platform);
export const isWindows = (platform: string) => /Win/i.test(platform);
/** This window's `navigator.platform`; empty outside a browser. */
export const currentPlatform = () => globalThis.navigator?.platform ?? "";

/** Label for a "reveal this file in the OS file manager" action. */
export function revealInFileManagerLabel(platform = currentPlatform()): string {
	if (isMac(platform)) return "Show in Finder";
	if (isWindows(platform)) return "Show in File Explorer";
	return "Show in File Manager";
}

/** The OS file manager's name, as an "open in" menu lists it (t3code's wording). */
export function fileManagerName(platform = currentPlatform()): string {
	if (isMac(platform)) return "Finder";
	if (isWindows(platform)) return "File Explorer";
	return "Files";
}
