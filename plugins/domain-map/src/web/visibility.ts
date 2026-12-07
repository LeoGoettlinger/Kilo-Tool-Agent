import { useSyncExternalStore } from "react";

export const DOMAIN_MAP_VISIBLE_STORAGE_KEY = "kilo.domain-map.visible";

export type VisibilityStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const defaultStorage = (): VisibilityStorage | undefined =>
	typeof localStorage === "undefined" ? undefined : localStorage;

/**
 * Window-local preference controlling whether the Domain Map's right-sidebar
 * panel contribution is shown (`kilo.domain-map/visible`).
 *
 * Defaults to hidden so turning on the `developer` flag does not add the right
 * sidebar rail until the user opts in from Settings → Developer → Domain Map.
 * Persists in `localStorage` across launches and falls back cleanly if storage
 * is unavailable.
 */
export class DomainMapVisibility {
	readonly #getStorage: () => VisibilityStorage | undefined;
	#visible = false;
	readonly #listeners = new Set<() => void>();

	constructor(getStorage: () => VisibilityStorage | undefined = defaultStorage) {
		this.#getStorage = getStorage;
	}

	get current(): boolean {
		return this.#visible;
	}

	load(): boolean {
		let next = false;
		try {
			next = this.#getStorage()?.getItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY) === "true";
		} catch {
			next = false;
		}
		this.#update(next);
		return this.#visible;
	}

	set(visible: boolean): void {
		try {
			const storage = this.#getStorage();
			if (visible) storage?.setItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY, "true");
			else storage?.removeItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY);
		} catch {
			// Ignore storage errors so the in-window toggle still works.
		}
		this.#update(visible);
	}

	subscribe(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#update(next: boolean): void {
		if (next === this.#visible) return;
		this.#visible = next;
		for (const listener of [...this.#listeners]) listener();
	}
}

export const domainMapVisibility = new DomainMapVisibility();

export function useDomainMapVisible(): boolean {
	return useSyncExternalStore(
		(onChange) => domainMapVisibility.subscribe(onChange),
		() => domainMapVisibility.current,
		() => domainMapVisibility.current,
	);
}
