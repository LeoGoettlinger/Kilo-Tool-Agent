import { afterEach, describe, expect, it, vi } from "vitest";

import { createFilesQueryClient, type DocumentsHandle } from "../documents.js";
import { cachedInstalledEditors, externalEditorsQuery } from "./external-editor-list.js";

const documents = {
	methods: { listExternalEditors: async () => ({ editors: ["vscode", "cursor"] }) },
} as unknown as DocumentsHandle;

afterEach(() => {
	vi.useRealTimers();
});

describe("the installed editors cache", () => {
	it("keeps a prefetched list for the window, with nothing observing it", async () => {
		vi.useFakeTimers();
		const queries = createFilesQueryClient();

		await queries.prefetchQuery(externalEditorsQuery(documents));
		await vi.advanceTimersByTimeAsync(60 * 60_000);

		expect(cachedInstalledEditors(queries)).toEqual(["cursor", "vscode"]);
	});
});
