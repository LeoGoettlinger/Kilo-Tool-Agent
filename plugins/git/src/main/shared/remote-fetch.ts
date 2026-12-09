import type { GitClientSlice } from "./git-client";

/**
 * Strict safe-name check for remotes interpolated into fetch refspecs
 * (kilocode's injection guard for `git remote` output): git remote names
 * never contain `/`, spaces, or a leading dash.
 */
export function isSafeRemoteName(name: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(name);
}

/**
 * Non-interactive env overlay for background fetches: an offline or
 * auth-challenged remote must fail fast instead of blocking on a credential or
 * SSH prompt. The user's own `GIT_SSH_COMMAND` always wins over BatchMode.
 */
export function nonInteractiveFetchEnv(): Record<string, string> {
	return {
		GCM_INTERACTIVE: "never",
		GIT_ASKPASS: "",
		GIT_TERMINAL_PROMPT: "0",
		SSH_ASKPASS: "",
		SSH_ASKPASS_REQUIRE: "never",
		...(process.env.GIT_SSH_COMMAND === undefined
			? { GIT_SSH_COMMAND: "ssh -o BatchMode=yes" }
			: {}),
	};
}

/**
 * The fetch remote: `origin` when present, else the first safe remote,
 * else `undefined` (local-only). Probe failures collapse to `undefined`.
 */
export async function resolvePrimaryRemote(
	client: Pick<GitClientSlice, "remotes">,
	cwd: string,
): Promise<string | undefined> {
	const remotes = await client.remotes({ cwd }).then(
		(names) => names.filter((name) => isSafeRemoteName(name)),
		() => [] as string[],
	);
	if (remotes.length === 0) return undefined;
	return remotes.includes("origin") ? "origin" : remotes[0];
}
