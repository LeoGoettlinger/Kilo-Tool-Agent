import { useEffect, useImperativeHandle, useState, type Ref } from "react";

const MODAL_BEHIND_ATTR = "data-modal-behind";
const activeStack: HTMLElement[] = [];

function isModalActive(element: HTMLElement): boolean {
	return element.hasAttribute("data-open") && !element.hasAttribute("data-ending-style");
}

function syncModalBehindAttributes(): void {
	const root = document.getElementById("root");
	if (root) {
		if (activeStack.length > 0) root.setAttribute(MODAL_BEHIND_ATTR, "");
		else root.removeAttribute(MODAL_BEHIND_ATTR);
	}
	const top = activeStack.at(-1);
	for (const element of activeStack) {
		if (element === top) element.removeAttribute(MODAL_BEHIND_ATTR);
		else element.setAttribute(MODAL_BEHIND_ATTR, "");
	}
}

/**
 * Tracks active modal popups in stacking order and stamps `data-modal-behind`
 * on `#root` and on any lower modal in the stack. This avoids broad `:has()`
 * selectors on `body` and `body > *` that would re-evaluate whenever transient
 * popovers, tooltips, or menus toggle `data-open`.
 */
export function trackModalLayer(element: HTMLElement): () => void {
	const update = () => {
		const active = isModalActive(element);
		const index = activeStack.indexOf(element);
		if (active && index === -1) {
			activeStack.push(element);
		} else if (!active && index !== -1) {
			activeStack.splice(index, 1);
			element.removeAttribute(MODAL_BEHIND_ATTR);
		}
		syncModalBehindAttributes();
	};

	update();
	const observer = new MutationObserver(update);
	observer.observe(element, {
		attributes: true,
		attributeFilter: ["data-open", "data-ending-style"],
	});

	return () => {
		observer.disconnect();
		const index = activeStack.indexOf(element);
		if (index !== -1) activeStack.splice(index, 1);
		element.removeAttribute(MODAL_BEHIND_ATTR);
		syncModalBehindAttributes();
	};
}

/** Composes modal-stack tracking onto a dialog popup's optional forwarded ref. */
export function useModalLayerRef(
	forwardedRef: Ref<HTMLDivElement> | undefined,
): (node: HTMLDivElement | null) => void {
	const [element, setElement] = useState<HTMLDivElement | null>(null);
	useImperativeHandle<HTMLDivElement | null, HTMLDivElement | null>(forwardedRef, () => element, [
		element,
	]);
	useEffect(() => {
		if (!element) return;
		return trackModalLayer(element);
	}, [element]);
	return setElement;
}
