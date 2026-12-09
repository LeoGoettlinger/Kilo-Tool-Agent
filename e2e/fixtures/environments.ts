import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { EnvironmentsPage } from "../pages/environments/environments-page.js";
import { type CondaSandbox, environmentsData } from "../testdata/environments.js";
import { removePathAfterAppStops } from "./shell.js";
import { test as settingsTest } from "./shell/settings.js";

async function seedEnvironment(envsDir: string, name: string): Promise<void> {
	// conda treats any folder with `conda-meta/history` as an (empty) environment.
	const meta = path.join(envsDir, name, "conda-meta");
	await mkdir(meta, { recursive: true });
	await writeFile(path.join(meta, "history"), "");
}

async function createCondaSandbox(): Promise<CondaSandbox> {
	// The bridge reports realpaths (macOS temp dirs are /var → /private/var symlinks).
	const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "kilo-e2e-conda-")));
	removePathAfterAppStops(root);
	const envsDir = path.join(root, "envs");
	const sortEnvsDirs = [
		path.join(root, "sort-a"),
		path.join(root, "sort-b"),
		path.join(root, "sort-c"),
	] as const;
	await seedEnvironment(envsDir, environmentsData.seededEnvName);
	// One environment per directory: sorting by name (alpha, MIKE, zulu) and by
	// location (sort-a, sort-b, sort-c) then produce different orders. MIKE is
	// all caps to pin the sort's case handling.
	await seedEnvironment(sortEnvsDirs[0], environmentsData.sortEnvNames.zulu);
	await seedEnvironment(sortEnvsDirs[1], environmentsData.sortEnvNames.alpha);
	await seedEnvironment(sortEnvsDirs[2], environmentsData.sortEnvNames.mike);
	// Keep a real create hermetic: no network and no default packages, so an
	// environment with no requested packages needs no repodata.
	const condarcPath = path.join(root, "condarc");
	await writeFile(condarcPath, "offline: true\ncreate_default_packages: []\n");
	return { envsDir, pkgsDir: path.join(root, "pkgs"), condarcPath, sortEnvsDirs };
}

export const test = settingsTest.extend<
	{ environmentsPage: EnvironmentsPage },
	{ condaSandbox: CondaSandbox }
>({
	// Its own worker: the bundled conda bridge inherits these, so new environments land in the
	// sandbox and are never registered in the developer's `~/.conda/environments.txt`. HOME stays
	// intact — overriding it stops the Kilo server from starting, which leaves sign-in pending.
	appIsolationKey: "environments",
	condaSandbox: [
		// oxlint-disable-next-line no-empty-pattern -- Playwright requires `{}` destructuring
		async ({}, use) => {
			await use(await createCondaSandbox());
		},
		{ scope: "worker" },
	],
	appLaunchEnv: [
		async ({ condaSandbox }, use) => {
			await use({
				CONDA_ENVS_PATH: [condaSandbox.envsDir, ...condaSandbox.sortEnvsDirs].join(path.delimiter),
				CONDA_PKGS_DIRS: condaSandbox.pkgsDir,
				CONDA_REGISTER_ENVS: "false",
				CONDARC: condaSandbox.condarcPath,
			});
		},
		{ scope: "worker" },
	],
	environmentsPage: async ({ condaSandbox }, use) => {
		await use(new EnvironmentsPage(condaSandbox));
	},
});

export const { expect } = test;
