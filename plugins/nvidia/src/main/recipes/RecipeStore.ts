import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import type { KernelLogger } from "@kilo-desktop/kernel";

import { parseRecipeCatalog, type RecipeCatalog } from "./recipe-catalog";

/**
 * NVIDIA's local inference recipes, pinned to a reviewed commit: recipes
 * carry launch commands, so a new revision is adopted by changing this pin,
 * not by whatever `main` holds at the time.
 */
export const RECIPES_REVISION = "bb515086841e7a81e7d51925561338e7dee35023";
export const RECIPES_BASE_URL = `https://raw.githubusercontent.com/NVIDIA/local-ai-inference-recipes/${RECIPES_REVISION}/`;

const CATALOG_FILE = "catalog.json";
const RECOMMENDED_FILE = "recommended_catalog.json";

export interface RecipeStoreOptions {
	readonly fetch: typeof globalThis.fetch;
	/** Where the last fetched catalog is kept, so recipes resolve offline and at startup. */
	readonly cacheDir: string;
	readonly logger: Pick<KernelLogger, "warn">;
	readonly baseUrl?: string;
}

/**
 * Owns the recipe catalog kilo.nvidia reads: fetched once per plugin
 * lifetime from the pinned revision (the revision never changes under it),
 * cached on disk, and read back from that cache at startup so launch recipes
 * resolve before (or without) the network. `current()` is synchronous so
 * presets can render from it; listeners hear when it changes.
 */
export class RecipeStore {
	readonly #options: RecipeStoreOptions;
	readonly #listeners = new Set<() => void>();
	#current: RecipeCatalog | undefined;
	#fetched: Promise<RecipeCatalog> | undefined;

	constructor(options: RecipeStoreOptions) {
		this.#options = options;
	}

	current(): RecipeCatalog | undefined {
		return this.#current;
	}

	subscribe(onChange: () => void): () => void {
		this.#listeners.add(onChange);
		return () => this.#listeners.delete(onChange);
	}

	/** Reads the cached catalog, if any; never fails. */
	async loadCached(): Promise<void> {
		if (this.#current) return;
		try {
			const [catalog, recommended] = await Promise.all([
				readJson(path.join(this.#options.cacheDir, CATALOG_FILE)),
				readJson(path.join(this.#options.cacheDir, RECOMMENDED_FILE)).catch(() => undefined),
			]);
			if (this.#current) return;
			this.#set(parseRecipeCatalog(catalog, recommended));
		} catch {
			// No cache yet, or an unreadable one: the next fetch replaces it.
		}
	}

	/** The pinned catalog from the network (once), falling back to the cache. */
	async load(): Promise<RecipeCatalog> {
		this.#fetched ??= this.#fetch().catch(async (error: unknown) => {
			this.#fetched = undefined;
			await this.loadCached();
			if (this.#current) {
				this.#options.logger.warn(
					`Could not refresh NVIDIA's recipes; using the cached ones: ${errorMessage(error)}`,
				);
				return this.#current;
			}
			throw error;
		});
		return this.#fetched;
	}

	async #fetch(): Promise<RecipeCatalog> {
		const baseUrl = this.#options.baseUrl ?? RECIPES_BASE_URL;
		const [catalogText, recommendedText] = await Promise.all([
			this.#fetchText(new URL(CATALOG_FILE, baseUrl)),
			this.#fetchText(new URL(RECOMMENDED_FILE, baseUrl)).catch(() => undefined),
		]);
		const catalog = parseRecipeCatalog(
			JSON.parse(catalogText),
			recommendedText === undefined ? undefined : JSON.parse(recommendedText),
		);
		await this.#writeCache(catalogText, recommendedText).catch((error: unknown) =>
			this.#options.logger.warn(`Could not cache NVIDIA's recipes: ${errorMessage(error)}`),
		);
		this.#set(catalog);
		return catalog;
	}

	async #fetchText(url: URL): Promise<string> {
		const response = await this.#options.fetch(url);
		if (!response.ok) throw new Error(`NVIDIA's recipes returned HTTP ${String(response.status)}.`);
		return response.text();
	}

	async #writeCache(catalog: string, recommended: string | undefined): Promise<void> {
		await mkdir(this.#options.cacheDir, { recursive: true });
		await writeAtomically(path.join(this.#options.cacheDir, CATALOG_FILE), catalog);
		if (recommended !== undefined) {
			await writeAtomically(path.join(this.#options.cacheDir, RECOMMENDED_FILE), recommended);
		}
	}

	#set(catalog: RecipeCatalog): void {
		this.#current = catalog;
		for (const listener of this.#listeners) listener();
	}
}

async function readJson(filePath: string): Promise<unknown> {
	return JSON.parse(await readFile(filePath, "utf8"));
}

async function writeAtomically(filePath: string, contents: string): Promise<void> {
	const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
	await writeFile(temporary, contents, "utf8");
	await rename(temporary, filePath);
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
