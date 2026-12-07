import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeNetwork } from "../../test/fake-hugging-face";
import { RecipeStore } from "./RecipeStore";

const roots: string[] = [];
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function store(fetch: typeof globalThis.fetch, cacheDir?: string) {
	const dir = cacheDir ?? (await mkdtemp(path.join(tmpdir(), "nvidia-recipes-")));
	roots.push(dir);
	const logger = { warn: vi.fn() };
	return {
		dir,
		logger,
		recipes: new RecipeStore({
			fetch,
			cacheDir: dir,
			logger,
			baseUrl: "https://recipes.test/recipes/",
		}),
	};
}

describe("RecipeStore", () => {
	it("fetches the pinned catalog once, with its recommended recipes, and tells listeners", async () => {
		const network = fakeNetwork();
		const fetch = vi.fn(network.fetch);
		const { recipes } = await store(fetch);
		const onChange = vi.fn();
		recipes.subscribe(onChange);

		const catalog = await recipes.load();
		await recipes.load();

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(catalog.models.map((model) => model.id)).toContain("qwen/qwen3.8-27b");
		expect(
			catalog.recommended.has(
				"qwen/qwen3.8-27b/geforce-rtx/windows/llama-cpp/24gb/iq4-xs/vision-mtp",
			),
		).toBe(true);
		expect(recipes.current()).toBe(catalog);
		expect(onChange).toHaveBeenCalledOnce();
	});

	it("reads the cached catalog at startup and offline", async () => {
		const { dir } = await store(fakeNetwork().fetch);
		const first = await store(fakeNetwork().fetch, dir);
		await first.recipes.load();

		const offline = async () => {
			throw new Error("offline");
		};
		const later = await store(offline, dir);
		await later.recipes.loadCached();
		expect(later.recipes.current()?.models.length).toBeGreaterThan(0);

		const cold = await store(offline, dir);
		await expect(cold.recipes.load()).resolves.toMatchObject({ models: expect.any(Array) });
		expect(cold.logger.warn).toHaveBeenCalledWith(expect.stringContaining("cached"));
	});

	it("fails without the network or a cache, and tries again next time", async () => {
		let online = false;
		const network = fakeNetwork();
		const { recipes } = await store(async (input) => {
			if (!online) return new Response("", { status: 503 });
			return network.fetch(input);
		});

		await expect(recipes.load()).rejects.toThrow("HTTP 503");
		online = true;
		await expect(recipes.load()).resolves.toMatchObject({ models: expect.any(Array) });
	});
});
