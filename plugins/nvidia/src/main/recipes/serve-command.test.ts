import { describe, expect, it } from "vitest";

import { parseServeCommand } from "./serve-command";

describe("parseServeCommand", () => {
	it("reads a bash command's flags by their long names", () => {
		expect(
			parseServeCommand(`llama-server -hf "unsloth/gemma-GGUF" \\
  -hff "gemma-Q4_K_M.gguf" \\
  --no-mmproj \\
  -ngl 999 \\
  --ctx-size 65536 \\
  --temp=1.0`),
		).toEqual([
			{ name: "hf-repo", value: "unsloth/gemma-GGUF" },
			{ name: "hf-file", value: "gemma-Q4_K_M.gguf" },
			{ name: "no-mmproj", value: "true" },
			{ name: "n-gpu-layers", value: "999" },
			{ name: "ctx-size", value: "65536" },
			{ name: "temp", value: "1.0" },
		]);
	});

	it("reads a PowerShell command with backtick continuations and quoted JSON", () => {
		expect(
			parseServeCommand(`.\\llama-server.exe \`
  --port 9931 \`
  --chat-template-kwargs '{"enable_thinking":true}' \`
  --repeat-penalty -1 \`
  -lzm 3 \`
  --backend-sampling`),
		).toEqual([
			{ name: "port", value: "9931" },
			{ name: "chat-template-kwargs", value: '{"enable_thinking":true}' },
			{ name: "repeat-penalty", value: "-1" },
			{ name: "backend-sampling", value: "true" },
		]);
	});

	it("has no flags without a llama-server invocation", () => {
		expect(parseServeCommand("vllm serve model --port 8000")).toEqual([]);
	});
});
