import { spawnSync } from "node:child_process";
import { writeSync } from "node:fs";
import { fileURLToPath } from "node:url";

const stsOrigin = "https://sts.kiloapps.io";
const maxResponseBytes = 1024 * 1024;

const apple = [
	"OSX_BUILD_CERTIFICATE_BASE64",
	"OSX_P12_PASSWORD",
	"OSX_NOTARIZATION_KEY",
	"OSX_NOTARIZATION_KEY_ID",
	"OSX_NOTARIZATION_KEY_ISSUER",
];
const sentry = "DESKTOP_SENTRY_AUTH_TOKEN";
const release = "pnpm --filter @kilo-desktop/desktop run publish -- --dry-run";
const signingScript = fileURLToPath(new URL("../setup-macos-codesign/signing.sh", import.meta.url));
const operations = {
	"mac-build": { names: apple, command: "pnpm run make", mac: true },
	"mac-release": { names: [...apple, sentry], command: release, mac: true },
	release: { names: [sentry], command: release, mac: false },
};

function fail(message) {
	console.error(`::error title=Kilo credentials::${message}`);
	process.exit(1);
}

function mask(value) {
	// Workflow commands decode percent, CR and LF; mask both the entire value
	// and its individual nonblank lines (e.g. a multiline notarization key).
	for (const text of new Set([value, ...value.split(/[\r\n]+/)])) {
		if (text.trim()) {
			const escaped = text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
			writeSync(1, `::add-mask::${escaped}\n`);
		}
	}
}

async function requestJson(label, url, options) {
	const response = await fetch(url, {
		...options,
		redirect: "manual",
		signal: AbortSignal.timeout(30_000),
	}).catch(() => fail(`${label} request failed.`));
	if (response.status !== 200) fail(`${label} returned HTTP ${response.status}.`);
	if (!response.body) fail(`${label} returned no response body.`);

	try {
		let size = 0;
		const chunks = [];
		for await (const chunk of response.body) {
			size += chunk.byteLength;
			if (size > maxResponseBytes) fail(`${label} response is too large.`);
			chunks.push(chunk);
		}
		return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
	} catch {
		fail(`${label} returned an unreadable JSON response.`);
	}
}

async function main() {
	const workload = process.env.INPUT_WORKLOAD ?? "";
	const operation = process.env.INPUT_OPERATION ?? "";
	if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(workload)) fail("Expected an STS workload name.");
	if (!Object.hasOwn(operations, operation)) fail("Expected a supported packaging operation.");
	const { names, command, mac } = operations[operation];
	if (mac !== (process.platform === "darwin")) {
		fail("The packaging operation does not match this runner.");
	}

	const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
	const requestUrl = URL.parse(process.env.ACTIONS_ID_TOKEN_REQUEST_URL ?? "");
	if (!requestToken || requestUrl?.protocol !== "https:") {
		fail("GitHub OIDC is unavailable; the job needs id-token: write.");
	}
	requestUrl.searchParams.set("audience", stsOrigin);
	const oidc = await requestJson("GitHub OIDC", requestUrl, {
		headers: { Authorization: `Bearer ${requestToken}` },
	});
	const token = oidc?.value;
	if (typeof token !== "string" || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
		fail("GitHub OIDC did not return a token.");
	}
	mask(token);

	const bundle = await requestJson("STS", `${stsOrigin}/v1/bundle`, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: "{}",
	});
	if (
		bundle?.status !== "ok" ||
		bundle.workload !== workload ||
		bundle.environment !== "production"
	) {
		fail(`STS did not return the expected ${workload} bundle.`);
	}
	if (bundle.stale !== false) fail("STS did not return a fresh bundle.");
	if (
		!Array.isArray(bundle.missing) ||
		!bundle.secrets ||
		typeof bundle.secrets !== "object" ||
		Array.isArray(bundle.secrets)
	) {
		fail("STS returned an invalid bundle.");
	}

	const values = new Map();
	const missing = [];
	const reportedMissing = new Set(bundle.missing);
	const requested = new Set(names);
	for (const name of names) {
		const value = Object.hasOwn(bundle.secrets, name) ? bundle.secrets[name]?.value : undefined;
		if (
			typeof value !== "string" ||
			!value.trim() ||
			value.includes("\0") ||
			reportedMissing.has(name)
		) {
			missing.push(name);
		} else {
			values.set(name, value);
		}
	}
	if (Object.keys(bundle.secrets).some((name) => !requested.has(name))) {
		fail("STS returned keys outside this packaging operation.");
	}
	if (missing.length) fail(`STS bundle lacks usable values for: ${missing.join(", ")}.`);

	const env = { ...process.env };
	delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
	delete env.ACTIONS_ID_TOKEN_REQUEST_URL;
	delete env.GITHUB_OUTPUT;
	delete env.GITHUB_ENV;
	delete env.SENTRY_AUTH_TOKEN;
	for (const name of apple) delete env[name];
	for (const [name, value] of values) {
		mask(value);
		env[name === sentry ? "SENTRY_AUTH_TOKEN" : name] = value;
	}
	const args = mac ? ["-e", signingScript, command] : ["-ec", command];
	const child = spawnSync("bash", args, { env, stdio: "inherit" });
	if (child.error || child.status === null) fail("Could not run the packaging command.");
	process.exitCode = child.status;
}

// Never print uncaught errors: they can contain URLs, response bodies or credentials.
await main().catch(() => fail("Could not retrieve or consume the STS bundle."));
