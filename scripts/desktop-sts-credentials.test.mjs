import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const script = fileURLToPath(
	new URL("../.github/actions/kilo-credentials/kilo-credentials.mjs", import.meta.url),
);
const workload = "ci-desktop-fixture";
const requestToken = "fixture-request-token";
const oidcToken = "fixture.header.signature";
const appleKey =
	"-----BEGIN FIXTURE KEY-----\nline%0Awith%characters\r\n-----END FIXTURE KEY-----\n";
const sentryToken = "synthetic-sentry-upload-value";
const releaseValues = { DESKTOP_SENTRY_AUTH_TOKEN: sentryToken };
const appleValues = {
	OSX_BUILD_CERTIFICATE_BASE64: "Y2VydGlmaWNhdGU=",
	OSX_P12_PASSWORD: "synthetic-password",
	OSX_NOTARIZATION_KEY: appleKey,
	OSX_NOTARIZATION_KEY_ID: "fixture-key-id",
	OSX_NOTARIZATION_KEY_ISSUER: "fixture-issuer",
};

function bundle(values = releaseValues) {
	return {
		status: "ok",
		workload,
		environment: "production",
		stale: false,
		missing: [],
		secrets: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }])),
	};
}

function runExchange(
	t,
	{
		response = bundle(),
		status = 200,
		oidc = { value: oidcToken },
		operation = "release",
		mac = false,
		consumerStatus = 0,
	} = {},
) {
	const directory = mkdtempSync(join(tmpdir(), "desktop-sts-test-"));
	t.after(() => rmSync(directory, { force: true, recursive: true }));
	const outputPath = join(directory, "output");
	const envPath = join(directory, "env");
	const testEntry = join(directory, "pnpm");
	writeFileSync(
		testEntry,
		`#!/usr/bin/env node
		const assert = require('node:assert/strict');
		const fs = require('node:fs');
		assert.equal(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined);
		assert.equal(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, undefined);
		assert.equal(process.env.GITHUB_OUTPUT, undefined);
		assert.equal(process.env.GITHUB_ENV, undefined);
		assert.equal(process.env.OSX_NOTARIZATION_KEY, undefined);
		assert.equal(process.env.OSX_P12_PASSWORD, undefined);
		assert.equal(process.env.SENTRY_AUTH_TOKEN, ${JSON.stringify(operation === "mac-build" ? undefined : sentryToken)});
		assert.deepEqual(process.argv.slice(2), ${JSON.stringify(operation === "mac-build" ? ["run", "make"] : ["--filter", "@kilo-desktop/desktop", "run", "publish", "--", "--dry-run"])});
		if (${mac}) {
			assert.equal(process.env.APPLE_SIGNING_IDENTITY, 'Developer ID Application: Fixture');
			assert.equal(process.env.APPLE_API_KEY_ID, 'fixture-key-id');
			assert.equal(process.env.APPLE_API_ISSUER, 'fixture-issuer');
			assert.equal(fs.readFileSync(process.env.APPLE_API_KEY, 'utf8'), ${JSON.stringify(appleKey)});
		} else {
			assert.equal(process.env.APPLE_API_KEY, undefined);
		}
		console.log('synthetic packaging command ran');
		process.exit(${consumerStatus});
	`,
		{ mode: 0o755 },
	);
	writeFileSync(
		join(directory, "security"),
		`#!/bin/bash
		if [[ "$1" == find-identity ]]; then
			printf '1) fixture "Developer ID Application: Fixture"\\n'
		fi
	`,
		{ mode: 0o755 },
	);
	const fakeFetch = `
		import assert from 'node:assert/strict';
		Object.defineProperty(process, 'platform', { value: ${JSON.stringify(mac ? "darwin" : "linux")} });
		let requests = 0;
		globalThis.fetch = async (url, options) => {
			assert.equal(options.redirect, 'manual');
			assert.ok(options.signal instanceof AbortSignal);
			if (requests++ === 0) {
				assert.equal(url.href, 'https://oidc.example.invalid/request?api-version=2&audience=https%3A%2F%2Fsts.kiloapps.io');
				assert.equal(options.headers.Authorization, 'Bearer ${requestToken}');
				assert.equal(options.method, undefined);
				return Response.json(${JSON.stringify(oidc)});
			}
			assert.equal(requests, 2);
			assert.equal(url, 'https://sts.kiloapps.io/v1/bundle');
			assert.equal(options.method, 'POST');
			assert.equal(options.headers.Authorization, 'Bearer ${oidcToken}');
			assert.equal(options.headers['Content-Type'], 'application/json');
			assert.equal(options.body, '{}');
			return Response.json(${JSON.stringify(response)}, { status: ${status} });
		};
	`;
	const result = spawnSync(
		process.execPath,
		["--import", `data:text/javascript,${encodeURIComponent(fakeFetch)}`, script],
		{
			encoding: "utf8",
			timeout: 5000,
			env: {
				PATH: `${directory}:${process.env.PATH}`,
				ACTIONS_ID_TOKEN_REQUEST_TOKEN: requestToken,
				ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example.invalid/request?api-version=2",
				GITHUB_OUTPUT: outputPath,
				GITHUB_ENV: envPath,
				GITHUB_RUN_ID: "1",
				RUNNER_TEMP: directory,
				INPUT_WORKLOAD: workload,
				INPUT_OPERATION: operation,
			},
		},
	);
	if (result.error) throw result.error;
	assert.equal(existsSync(outputPath), false);
	assert.equal(existsSync(envPath), false);
	assert.equal(existsSync(join(directory, "notarization.key")), false);
	return result;
}

test("gives a non-macOS release command only the upload token", (t) => {
	const result = runExchange(t);
	assert.equal(result.status, 0, result.stderr);
	assert.equal(result.stderr, "");
	assert.equal(result.stdout.includes(requestToken), false);
	assert.match(result.stdout, /^::add-mask::fixture\.header\.signature$/m);
	assert.match(result.stdout, /^synthetic packaging command ran$/m);
});

for (const operation of ["mac-build", "mac-release"]) {
	test(`${operation} prepares Apple signing for the same packaging invocation`, (t) => {
		const response = bundle(
			operation === "mac-build" ? appleValues : { ...appleValues, ...releaseValues },
		);
		const result = runExchange(t, { mac: true, operation, response });
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /^::add-mask::line%250Awith%25characters$/m);
		assert.match(result.stdout, /^synthetic packaging command ran$/m);
	});
}

test("propagates a failed packaging command without retaining credentials", (t) => {
	const result = runExchange(t, { consumerStatus: 17 });
	assert.equal(result.status, 17);
	assert.match(result.stdout, /^synthetic packaging command ran$/m);
});

const failures = [
	["wrong workload", { response: { ...bundle(), workload: "ci-other" } }, /expected .* bundle/],
	["stale bundle", { response: { ...bundle(), stale: true } }, /fresh bundle/],
	[
		"wrong service environment",
		{ response: { ...bundle(), environment: "staging" } },
		/expected .* bundle/,
	],
	["missing key", { response: bundle({}) }, /lacks usable values for: DESKTOP_SENTRY_AUTH_TOKEN/],
	["blank key", { response: bundle({ DESKTOP_SENTRY_AUTH_TOKEN: " \t" }) }, /lacks usable values/],
	[
		"unexpected Apple key in non-macOS bundle",
		{ response: bundle({ ...releaseValues, ...appleValues }) },
		/keys outside/,
	],
	[
		"key explicitly reported missing",
		{ response: { ...bundle(), missing: ["DESKTOP_SENTRY_AUTH_TOKEN"] } },
		/lacks usable values/,
	],
	["wrong platform", { operation: "mac-build" }, /does not match this runner/],
	["STS denial", { status: 403 }, /STS returned HTTP 403/],
	["redirect", { status: 302 }, /STS returned HTTP 302/],
	["missing OIDC assertion", { oidc: {} }, /did not return a token/],
];
for (const [name, options, error] of failures) {
	test(`fails before launching the packaging command: ${name}`, (t) => {
		const result = runExchange(t, options);
		assert.equal(result.status, 1);
		assert.match(result.stderr, error);
		assert.doesNotMatch(result.stdout, /synthetic packaging command ran/);
		assert.equal(result.stdout.includes(sentryToken), false);
		assert.equal(result.stderr.includes(sentryToken), false);
	});
}
