import { createHash } from "node:crypto";

import { remainingShards, type HfFileRef } from "../main/hf/hf-url";
import { recipeFileRefs } from "../main/model-catalog";
import { parseRecipeCatalog } from "../main/recipes/recipe-catalog";
import catalogJson from "./fixtures/catalog.json";
import recommendedJson from "./fixtures/recommended_catalog.json";

export const COMMIT = "c".repeat(40);

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** A file's stand-in size: stable, and big enough to read as a model. */
export const sizeOf = (path: string) => 1_000_000 + path.length;

/** Every file the fixture recipes name, by repo, as Hugging Face's tree API lists them. */
function fixtureFiles(): Map<string, string[]> {
	const files = new Map<string, Set<string>>();
	const add = (ref: HfFileRef | null) => {
		if (!ref) return;
		const paths = files.get(ref.repo) ?? new Set<string>();
		paths.add(ref.path);
		files.set(ref.repo, paths);
	};
	for (const model of parseRecipeCatalog(catalogJson).models) {
		for (const recipe of model.recipes) {
			if (recipe.backend !== "llama-cpp") continue;
			const refs = recipeFileRefs(recipe);
			add(refs.main);
			if (refs.main) remainingShards(refs.main).forEach(add);
			add(refs.draft);
			add(refs.mmproj);
		}
	}
	return new Map([...files].map(([repo, paths]) => [repo, [...paths]]));
}

/**
 * A `fetch` serving the fixture recipe catalog (under `recipes/`) and
 * Hugging Face's revision and tree API for every file it names, each pinned
 * to `COMMIT`. `missing` repos answer 404. Requests are recorded.
 */
export function fakeNetwork(options: { readonly missing?: readonly string[] } = {}) {
	const files = fixtureFiles();
	const requests: string[] = [];
	const json = (body: unknown) => new Response(JSON.stringify(body));
	const fetch = async (input: string | URL | Request): Promise<Response> => {
		const url = new URL(input instanceof Request ? input.url : input);
		requests.push(url.href);
		if (url.pathname.endsWith("/recipes/catalog.json")) return json(catalogJson);
		if (url.pathname.endsWith("/recipes/recommended_catalog.json")) return json(recommendedJson);
		const revision = /^\/api\/models\/([^/]+\/[^/]+)\/revision\/(.+)$/.exec(url.pathname);
		if (revision) {
			if (options.missing?.includes(revision[1]!)) return new Response("", { status: 404 });
			return json({ sha: COMMIT });
		}
		const tree = /^\/api\/models\/([^/]+\/[^/]+)\/tree\/([0-9a-f]{40})(?:\/(.*))?$/.exec(
			url.pathname,
		);
		if (tree) {
			const [, repo, , folder = ""] = tree;
			if (options.missing?.includes(repo!)) return new Response("", { status: 404 });
			const prefix = folder ? `${decodeURIComponent(folder)}/` : "";
			const entries = (files.get(repo!) ?? [])
				.filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/"))
				.map((path) => ({
					type: "file",
					path,
					size: sizeOf(path),
					lfs: { oid: sha256(`${repo}/${path}`), size: sizeOf(path) },
				}));
			return json([...entries, { type: "file", path: `${prefix}README.md`, size: 10 }]);
		}
		return new Response("", { status: 404 });
	};
	return { fetch, requests, sha256: (repo: string, path: string) => sha256(`${repo}/${path}`) };
}
