/**
 * Reads the llama-server invocation out of a recipe's `serve.command`, as
 * written for bash (`\` line continuations) or PowerShell (`` ` ``): the
 * flags after `llama-server`, in order, by their long names.
 */
export interface ServeFlag {
	readonly name: string;
	/** "true" for a switch. */
	readonly value: string;
}

/** llama-server's short options the recipes use, by long name. Unknown short options are dropped. */
const SHORT_FLAGS: Readonly<Record<string, string>> = {
	c: "ctx-size",
	fa: "flash-attn",
	fit: "fit",
	hf: "hf-repo",
	hff: "hf-file",
	hfr: "hf-repo",
	hfrd: "hf-repo-draft",
	hffd: "hf-file-draft",
	m: "model",
	md: "model-draft",
	ngl: "n-gpu-layers",
	ngld: "n-gpu-layers-draft",
	np: "parallel",
	b: "batch-size",
	ub: "ubatch-size",
	t: "threads",
	ctk: "cache-type-k",
	ctv: "cache-type-v",
};

const NUMBER = /^-?\d+(\.\d+)?$/;

function tokenize(command: string): string[] {
	const text = command.replace(/[\\`][ \t]*\r?\n/g, " ");
	const tokens: string[] = [];
	let token = "";
	let started = false;
	let quote: "'" | '"' | undefined;
	for (const character of text) {
		if (quote) {
			if (character === quote) quote = undefined;
			else token += character;
			continue;
		}
		if (character === "'" || character === '"') {
			quote = character;
			started = true;
			continue;
		}
		if (/\s/.test(character)) {
			if (started) tokens.push(token);
			token = "";
			started = false;
			continue;
		}
		token += character;
		started = true;
	}
	if (started) tokens.push(token);
	return tokens;
}

const isFlag = (token: string) => token.startsWith("-") && token.length > 1 && !NUMBER.test(token);

export function parseServeCommand(command: string): ServeFlag[] {
	const tokens = tokenize(command);
	const start = tokens.findIndex((token) => /(^|[\\/])llama-server(\.exe)?$/i.test(token));
	if (start < 0) return [];
	const flags: ServeFlag[] = [];
	for (let index = start + 1; index < tokens.length; index += 1) {
		const token = tokens[index]!;
		if (!isFlag(token)) continue;
		const long = token.startsWith("--");
		const [rawName, inlineValue] = token.slice(long ? 2 : 1).split(/=(.*)/s, 2) as [
			string,
			string | undefined,
		];
		const name = long ? rawName.toLowerCase() : SHORT_FLAGS[rawName];
		let value = inlineValue;
		if (value === undefined) {
			const next = tokens[index + 1];
			if (next !== undefined && !isFlag(next)) {
				value = next;
				index += 1;
			}
		}
		if (name) flags.push({ name, value: value ?? "true" });
	}
	return flags;
}
