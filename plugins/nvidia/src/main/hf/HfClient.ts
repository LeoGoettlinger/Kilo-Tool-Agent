import { z } from "zod";

import type { HfFileRef } from "./hf-url";

const COMMIT = /^[0-9a-f]{40}$/;
const DEFAULT_MAX_CONCURRENT = 6;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

const revisionSchema = z.object({ sha: z.string().regex(COMMIT) });
const treeSchema = z.array(
	z.object({
		type: z.string(),
		path: z.string(),
		size: z.number().int().nonnegative().optional(),
		lfs: z
			.object({ oid: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().positive() })
			.optional(),
	}),
);

/** A file's identity at a pinned commit: what the download is checked against. */
export interface HfFileInfo {
	readonly ref: HfFileRef & { readonly revision: string };
	readonly sizeBytes: number;
	readonly sha256: string;
}

export interface HfClientOptions {
	readonly fetch: typeof globalThis.fetch;
	readonly baseUrl?: string;
	readonly maxConcurrent?: number;
	readonly requestTimeoutMs?: number;
}

/**
 * Reads Hugging Face's public model API: a revision pinned to its commit,
 * and the size and SHA-256 (the LFS oid) of the files in a repo folder.
 * Folder listings at a commit never change, so they are kept for the plugin's
 * lifetime; branch revisions are resolved once per lifetime too.
 */
export class HfClient {
	readonly #options: HfClientOptions;
	readonly #revisions = new Map<string, Promise<string>>();
	readonly #folders = new Map<string, Promise<ReadonlyMap<string, HfFileInfo>>>();
	readonly #waiters: (() => void)[] = [];
	#inFlight = 0;

	constructor(options: HfClientOptions) {
		this.#options = options;
	}

	/** The file at its revision's commit, with its size and SHA-256; rejects when it isn't an LFS file. */
	async fileInfo(ref: HfFileRef, signal?: AbortSignal): Promise<HfFileInfo> {
		const commit = await this.resolveRevision(ref.repo, ref.revision, signal);
		const folder = ref.path.includes("/") ? ref.path.slice(0, ref.path.lastIndexOf("/")) : "";
		const files = await this.#folder(ref.repo, commit, folder, signal);
		const info = files.get(ref.path);
		if (!info) throw new Error(`${ref.repo}/${ref.path} is not available on Hugging Face.`);
		return info;
	}

	resolveRevision(repo: string, revision: string, signal?: AbortSignal): Promise<string> {
		if (COMMIT.test(revision)) return Promise.resolve(revision);
		const key = `${repo}@${revision}`;
		let pending = this.#revisions.get(key);
		if (!pending) {
			pending = this.#json(`api/models/${repo}/revision/${encodeURIComponent(revision)}`, signal)
				.then((body) => revisionSchema.parse(body).sha)
				.catch((error: unknown) => {
					this.#revisions.delete(key);
					throw error;
				});
			this.#revisions.set(key, pending);
		}
		return pending;
	}

	#folder(
		repo: string,
		commit: string,
		folder: string,
		signal?: AbortSignal,
	): Promise<ReadonlyMap<string, HfFileInfo>> {
		const key = `${repo}@${commit}/${folder}`;
		let pending = this.#folders.get(key);
		if (!pending) {
			const suffix = folder ? `/${folder.split("/").map(encodeURIComponent).join("/")}` : "";
			pending = this.#json(`api/models/${repo}/tree/${commit}${suffix}`, signal)
				.then((body) => {
					const entries = treeSchema.parse(body);
					return new Map(
						entries.flatMap((entry): [string, HfFileInfo][] =>
							entry.type === "file" && entry.lfs
								? [
										[
											entry.path,
											{
												ref: { repo, revision: commit, path: entry.path },
												sizeBytes: entry.lfs.size,
												sha256: entry.lfs.oid,
											},
										],
									]
								: [],
						),
					);
				})
				.catch((error: unknown) => {
					this.#folders.delete(key);
					throw error;
				});
			this.#folders.set(key, pending);
		}
		return pending;
	}

	async #runBounded<T>(task: () => Promise<T>): Promise<T> {
		const limit = Math.max(1, this.#options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT);
		if (this.#inFlight >= limit) {
			await new Promise<void>((resolve) => this.#waiters.push(resolve));
		}
		this.#inFlight += 1;
		try {
			return await task();
		} finally {
			this.#inFlight -= 1;
			this.#waiters.shift()?.();
		}
	}

	async #json(path: string, signal?: AbortSignal): Promise<unknown> {
		return this.#runBounded(async () => {
			signal?.throwIfAborted();
			const url = new URL(path, this.#options.baseUrl ?? "https://huggingface.co/");
			const timeout = AbortSignal.timeout(
				this.#options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
			);
			const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
			const response = await this.#options.fetch(url, { signal: combined });
			if (!response.ok) {
				throw new Error(
					`Hugging Face returned HTTP ${String(response.status)} for ${url.pathname}.`,
				);
			}
			return response.json();
		});
	}
}
