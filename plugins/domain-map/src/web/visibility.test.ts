import { describe, expect, it } from "vitest";

import {
	DOMAIN_MAP_VISIBLE_STORAGE_KEY,
	DomainMapVisibility,
	type VisibilityStorage,
} from "./visibility";

function memoryStorage(initial: Record<string, string> = {}): VisibilityStorage {
	const data = new Map(Object.entries(initial));
	return {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => void data.set(key, value),
		removeItem: (key) => void data.delete(key),
	};
}

describe("DomainMapVisibility", () => {
	it("defaults to hidden when nothing is stored", () => {
		const visibility = new DomainMapVisibility(() => memoryStorage());

		expect(visibility.current).toBe(false);
		expect(visibility.load()).toBe(false);
		expect(visibility.current).toBe(false);
	});

	it("loads a previously enabled preference from storage", () => {
		const storage = memoryStorage({ [DOMAIN_MAP_VISIBLE_STORAGE_KEY]: "true" });
		const visibility = new DomainMapVisibility(() => storage);

		expect(visibility.load()).toBe(true);
		expect(visibility.current).toBe(true);
	});

	it("persists changes and notifies listeners only when the value changes", () => {
		const storage = memoryStorage();
		const visibility = new DomainMapVisibility(() => storage);
		const seen: boolean[] = [];
		const stop = visibility.subscribe(() => void seen.push(visibility.current));

		visibility.set(false);
		visibility.set(true);
		visibility.set(true);
		expect(storage.getItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY)).toBe("true");

		visibility.set(false);
		expect(storage.getItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY)).toBeNull();

		stop();
		visibility.set(true);

		expect(seen).toEqual([true, false]);
		expect(visibility.current).toBe(true);
	});

	it("falls back to hidden when storage is unavailable or throws", () => {
		const broken: VisibilityStorage = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("denied");
			},
			removeItem: () => {
				throw new Error("denied");
			},
		};
		const visibility = new DomainMapVisibility(() => broken);

		expect(visibility.load()).toBe(false);
		expect(() => visibility.set(true)).not.toThrow();
		expect(visibility.current).toBe(true);
	});
});
