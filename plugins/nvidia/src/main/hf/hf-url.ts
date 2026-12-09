/** A file in a Hugging Face model repo at a revision (a branch, tag or commit). */
export interface HfFileRef {
	readonly repo: string;
	readonly revision: string;
	readonly path: string;
}

const HF_HOST = "huggingface.co";

/**
 * A `huggingface.co/{owner}/{repo}/(blob|resolve)/{revision}/{path}` URL as a
 * file reference; null for anything else (a repo page, another host).
 */
export function parseHfFileUrl(url: string): HfFileRef | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.protocol !== "https:" || parsed.hostname !== HF_HOST) return null;
	const [owner, name, kind, revision, ...rest] = parsed.pathname
		.split("/")
		.filter(Boolean)
		.map((segment) => decodeURIComponent(segment));
	if (
		!owner ||
		!name ||
		(kind !== "blob" && kind !== "resolve") ||
		!revision ||
		rest.length === 0
	) {
		return null;
	}
	return { repo: `${owner}/${name}`, revision, path: rest.join("/") };
}

/** The URL a file downloads from (Hugging Face redirects it to its CDN). */
export function hfResolveUrl(file: HfFileRef): string {
	const path = file.path.split("/").map(encodeURIComponent).join("/");
	return `https://${HF_HOST}/${file.repo}/resolve/${encodeURIComponent(file.revision)}/${path}`;
}

/** A file's name: its path's last segment. */
export function hfFileName(file: Pick<HfFileRef, "path">): string {
	return file.path.slice(file.path.lastIndexOf("/") + 1);
}

const SHARD = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/;

/**
 * The other shards of a split GGUF named by its first shard
 * (`model-00001-of-00003.gguf` → shards 2 and 3, in the same folder); none
 * for a single file.
 */
export function remainingShards(file: HfFileRef): HfFileRef[] {
	const name = hfFileName(file);
	const match = SHARD.exec(name);
	if (!match || match[2] !== "00001") return [];
	const [, stem, , total] = match;
	const count = Number.parseInt(total!, 10);
	const folder = file.path.slice(0, file.path.length - name.length);
	return Array.from({ length: Math.max(0, count - 1) }, (_, index) => ({
		...file,
		path: `${folder}${stem}-${String(index + 2).padStart(5, "0")}-of-${total}.gguf`,
	}));
}
