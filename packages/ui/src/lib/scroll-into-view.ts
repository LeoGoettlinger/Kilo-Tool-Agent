/**
 * Scrolls `element` into view within its nearest scrolling ancestor only.
 * `Element.scrollIntoView` scrolls every ancestor, including `overflow:
 * hidden` frames such as a dialog's popup, which shifts whole panes out of
 * place.
 */
export function scrollIntoNearestView(
	element: Element,
	{
		block = "start",
		behavior = "smooth",
		margin = 0,
	}: { block?: "start" | "center"; behavior?: ScrollBehavior; margin?: number } = {},
): void {
	const scroller = nearestScroller(element);
	if (!scroller) return;
	const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
	const offset = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
	const centering =
		block === "center"
			? (scroller.clientHeight - element.getBoundingClientRect().height) / 2
			: margin;
	scroller.scrollTo({
		top: scroller.scrollTop + offset - centering,
		behavior: reduceMotion ? "auto" : behavior,
	});
}

function nearestScroller(element: Element): HTMLElement | null {
	for (let node = element.parentElement; node; node = node.parentElement) {
		const { overflowY } = getComputedStyle(node);
		if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight)
			return node;
	}
	return null;
}
