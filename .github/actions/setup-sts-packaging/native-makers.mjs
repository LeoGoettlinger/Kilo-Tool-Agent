import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { dirname, join, resolve } from "node:path";

const desktop = resolve("apps/desktop/package.json");
function manifest(name, from = desktop) {
	const file = findPackageJSON(name, from);
	if (!file) throw new Error(`Missing maker dependency ${name}.`);
	return file;
}

if (process.platform !== "win32") {
	// The root postinstall normally marks the Forge entry point executable.
	chmodSync(join(dirname(manifest("@electron-forge/cli")), "dist/electron-forge.js"), 0o755);
}

if (process.platform === "darwin") {
	// Build the two DMG maker addons explicitly rather than running package lifecycle hooks.
	const maker = manifest("@electron-forge/maker-dmg");
	const installer = manifest("electron-installer-dmg", maker);
	const appdmg = manifest("appdmg", installer);
	const dsStore = manifest("ds-store", appdmg);
	const gyp = join(dirname(manifest("node-gyp")), "bin/node-gyp.js");
	const env = { ...process.env };
	delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
	delete env.ACTIONS_ID_TOKEN_REQUEST_URL;
	for (const [name, parent] of [
		["fs-xattr", appdmg],
		["macos-alias", dsStore],
	]) {
		const build = spawnSync(process.execPath, [gyp, "rebuild"], {
			cwd: dirname(manifest(name, parent)),
			env,
			stdio: "inherit",
		});
		if (build.status !== 0) throw new Error(`Failed to compile DMG maker dependency ${name}.`);
	}
}

if (process.platform === "win32") {
	// The Squirrel maker needs the host architecture's already-packaged 7-Zip files.
	const vendor = join(dirname(manifest("electron-winstaller")), "vendor");
	for (const extension of ["exe", "dll"]) {
		copyFileSync(join(vendor, `7z-${process.arch}.${extension}`), join(vendor, `7z.${extension}`));
	}
}
