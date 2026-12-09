import { describe, expect, it } from "vitest";

import { hfFileName, hfResolveUrl, parseHfFileUrl, remainingShards } from "./hf-url";

describe("Hugging Face file URLs", () => {
	it("reads blob and resolve URLs, nested paths included", () => {
		const ref = parseHfFileUrl(
			"https://huggingface.co/unsloth/Qwen3.8-Flash-Next-GGUF/blob/084c631/UD-IQ4_XS/Qwen-00001-of-00004.gguf",
		);
		expect(ref).toEqual({
			repo: "unsloth/Qwen3.8-Flash-Next-GGUF",
			revision: "084c631",
			path: "UD-IQ4_XS/Qwen-00001-of-00004.gguf",
		});
		expect(hfFileName(ref!)).toBe("Qwen-00001-of-00004.gguf");
		expect(hfResolveUrl({ ...ref!, revision: "abc" })).toBe(
			"https://huggingface.co/unsloth/Qwen3.8-Flash-Next-GGUF/resolve/abc/UD-IQ4_XS/Qwen-00001-of-00004.gguf",
		);
	});

	it("refuses repo pages and other hosts", () => {
		expect(parseHfFileUrl("https://huggingface.co/nvidia/Qwen3.8-27B-NVFP4")).toBeNull();
		expect(parseHfFileUrl("https://example.com/a/b/blob/main/c.gguf")).toBeNull();
		expect(parseHfFileUrl("not a url")).toBeNull();
	});

	it("names a split model's remaining shards next to its first", () => {
		const first = { repo: "o/r", revision: "main", path: "dir/model-00001-of-00003.gguf" };
		expect(remainingShards(first).map((shard) => shard.path)).toEqual([
			"dir/model-00002-of-00003.gguf",
			"dir/model-00003-of-00003.gguf",
		]);
		expect(remainingShards({ ...first, path: "model.gguf" })).toEqual([]);
		expect(remainingShards({ ...first, path: "model-00002-of-00003.gguf" })).toEqual([]);
	});
});
