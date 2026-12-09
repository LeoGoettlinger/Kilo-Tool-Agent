import path from "node:path";
import { fileURLToPath } from "node:url";

import { installReleaseArtifact } from "./fetch-release-artifact.js";

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const { RELEASE_ARTIFACT_PIN, RELEASE_ARTIFACT_DOWNLOAD, RELEASE_ARTIFACT_DESTINATION } =
		process.env;
	if (!RELEASE_ARTIFACT_PIN || !RELEASE_ARTIFACT_DOWNLOAD || !RELEASE_ARTIFACT_DESTINATION) {
		throw new Error("Missing release artifact pin, download directory or extraction destination.");
	}
	await installReleaseArtifact(
		RELEASE_ARTIFACT_PIN,
		RELEASE_ARTIFACT_DOWNLOAD,
		RELEASE_ARTIFACT_DESTINATION,
	);
}
