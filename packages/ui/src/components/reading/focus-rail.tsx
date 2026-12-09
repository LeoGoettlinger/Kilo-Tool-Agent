import { useEffect, useRef, useState } from "react";
import { BookOpenIcon } from "lucide-react";

import { Kbd } from "@kilo-desktop/ui/components/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kilo-desktop/ui/components/tooltip";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import {
	blockBox,
	blockIndexAt,
	blockIndexOf,
	readingBlocks,
	type ReadingBlock,
} from "@kilo-desktop/ui/lib/reading/blocks";

export interface FocusRailTarget {
	/** The reading surface (`[data-reading-surface]`) holding the block. */
	readonly surface: HTMLElement;
	readonly block: ReadingBlock;
	/** The block's index among the surface's reading blocks. */
	readonly index: number;
}

export interface FocusRailProps {
	/**
	 * The positioned element the rail overlays (`position: relative`); the
	 * circular button sits at its right edge beside the hovered paragraph.
	 */
	readonly host: HTMLElement | null;
	readonly onFocusFrom: (target: FocusRailTarget) => void;
	/** Which surfaces offer the rail; reading surfaces by default. */
	readonly surfaceSelector?: string;
	/** The Reading Mode shortcut as shown to the person, e.g. "⌘⇧F". */
	readonly shortcut?: string;
	/**
	 * "outside" sits the rail just beyond the host's right edge when its
	 * parent leaves room (a centred transcript column), else inside it.
	 */
	readonly placement?: "inside" | "outside";
	readonly qaId?: string;
}

const RAIL_VISUAL_SIZE = 32;
/** Extra invisible hit-area padding around the 32px circle (~19% wider / ~41% larger click target). */
const RAIL_HIT_PADDING = 3;
const RAIL_SIZE = RAIL_VISUAL_SIZE + RAIL_HIT_PADDING * 2;

interface Placement {
	/** The button's top, in the host's coordinates. */
	readonly top: number;
	readonly railLeft: number;
	/** Where the bridge to a rail outside the host starts; null when inside. */
	readonly bridgeLeft: number | null;
	readonly bridgeTop: number;
	readonly bridgeHeight: number;
}

/** How far the bridge reaches back over the host's edge, so rounding leaves no gap. */
const BRIDGE_OVERLAP = 2;

/** The rail and its bridge: the pointer over either keeps the rail locked on its block. */
const RAIL_PART = "[data-focus-rail-part]";

const CLIPS = new Set(["auto", "scroll", "hidden", "clip"]);

/** The part of the viewport an element can show in: the window cut by every clipping ancestor. */
function visibleArea(element: Element): { top: number; bottom: number } {
	let top = 0;
	let bottom = window.innerHeight;
	for (let node = element.parentElement; node; node = node.parentElement) {
		if (!CLIPS.has(getComputedStyle(node).overflowY)) continue;
		const box = node.getBoundingClientRect();
		top = Math.max(top, box.top);
		bottom = Math.min(bottom, box.bottom);
	}
	return { top, bottom };
}

function resolveTargetInSurface(
	surface: HTMLElement,
	element: Element | null,
	y: number,
): FocusRailTarget | null {
	const blocks = readingBlocks(surface);
	if (blocks.length === 0) return null;
	const direct = blockIndexOf(blocks, element);
	const index = direct >= 0 ? direct : blockIndexAt(blocks, y);
	const block = blocks[index];
	return block ? { surface, block, index } : null;
}

/**
 * "Read from here": while the pointer hovers a paragraph or block in a reading
 * surface, a circular open-book button appears at the right edge beside that
 * block and enters Reading Mode starting there. Placed outside the host, an
 * invisible bridge spans the gap across the hovered block's height so moving
 * horizontally off any line of the block reaches the button without leaving.
 */
export function FocusRail({
	host,
	onFocusFrom,
	surfaceSelector = "[data-reading-surface]",
	shortcut,
	placement: side = "inside",
	qaId = "focus-rail",
}: FocusRailProps) {
	const [placement, setPlacement] = useState<Placement | null>(null);
	const activeTargetRef = useRef<FocusRailTarget | null>(null);
	const latest = useLatestRef({ onFocusFrom, surfaceSelector, side });

	useEffect(() => {
		if (!host) return;
		let pressed = false;
		let frame = 0;
		let pointer: { x: number; y: number } | null = null;

		const hide = () => {
			activeTargetRef.current = null;
			setPlacement(null);
		};

		const placeForTarget = (target: FocusRailTarget) => {
			const area = visibleArea(host);
			const box = blockBox(target.block);
			const visibleTop = Math.max(area.top, box.top);
			const visibleBottom = Math.min(area.bottom, box.bottom);
			if (visibleBottom <= visibleTop) return hide();

			const hostBox = host.getBoundingClientRect();
			const surfaceBox = target.surface.getBoundingClientRect();
			const parentRight = host.parentElement?.getBoundingClientRect().right ?? hostBox.right;
			const outside =
				latest.current.side === "outside" && parentRight - hostBox.right >= RAIL_VISUAL_SIZE + 8;

			const anchorViewportY = visibleTop + Math.min((visibleBottom - visibleTop) / 2, 20);
			const railTop = anchorViewportY - hostBox.top + host.scrollTop - RAIL_SIZE / 2;
			const blockTopInHost = visibleTop - hostBox.top + host.scrollTop;
			const blockBottomInHost = visibleBottom - hostBox.top + host.scrollTop;
			const bridgeTop = Math.min(railTop, blockTopInHost);
			const bridgeBottom = Math.max(railTop + RAIL_SIZE, blockBottomInHost);

			activeTargetRef.current = target;
			setPlacement((prev) => {
				const railLeft = outside
					? hostBox.width + 6 - RAIL_HIT_PADDING
					: hostBox.width - RAIL_SIZE - (8 - RAIL_HIT_PADDING);
				const surfaceRightInHost = Math.min(surfaceBox.right - hostBox.left, hostBox.width);
				const bridgeStart = surfaceRightInHost - BRIDGE_OVERLAP;
				const bridgeLeft = railLeft > bridgeStart ? bridgeStart : null;
				const bridgeHeight = bridgeBottom - bridgeTop;
				if (
					prev &&
					Math.abs(prev.top - railTop) < 0.5 &&
					Math.abs(prev.railLeft - railLeft) < 0.5 &&
					prev.bridgeLeft === bridgeLeft &&
					Math.abs(prev.bridgeTop - bridgeTop) < 0.5 &&
					Math.abs(prev.bridgeHeight - bridgeHeight) < 0.5
				) {
					return prev;
				}
				return { top: railTop, railLeft, bridgeLeft, bridgeTop, bridgeHeight };
			});
		};

		const placeFromElement = (element: Element | null, y: number) => {
			if (element?.closest(RAIL_PART)) return;
			const surface = element?.closest<HTMLElement>(latest.current.surfaceSelector) ?? null;
			if (!surface || !host.contains(surface)) return hide();
			const target = resolveTargetInSurface(surface, element, y);
			if (!target) return hide();
			placeForTarget(target);
		};

		const selecting = () => {
			const selection = globalThis.getSelection?.();
			return Boolean(selection && !selection.isCollapsed);
		};

		const onMove = (event: PointerEvent) => {
			pointer = { x: event.clientX, y: event.clientY };
			const target = event.target instanceof Element ? event.target : null;
			if (target?.closest(RAIL_PART) && !pressed) return;
			if (pressed || event.buttons !== 0 || selecting()) return hide();
			placeFromElement(target, event.clientY);
		};

		const onDown = (event: PointerEvent) => {
			if ((event.target as Element | null)?.closest(RAIL_PART)) return;
			pressed = true;
			hide();
		};

		const onUp = () => {
			pressed = false;
		};

		const onLeave = () => {
			pointer = null;
			hide();
		};

		const onScroll = () => {
			if (!activeTargetRef.current || !pointer || frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				if (!activeTargetRef.current || !pointer) return;
				const under = document.elementFromPoint(pointer.x, pointer.y);
				if (under?.closest(RAIL_PART)) {
					const surfaces = [...host.querySelectorAll<HTMLElement>(latest.current.surfaceSelector)];
					const entries = surfaces.flatMap((surface) =>
						readingBlocks(surface).map((block, index) => ({ surface, block, index })),
					);
					const next =
						entries[
							blockIndexAt(
								entries.map(({ block }) => block),
								pointer.y,
							)
						] ?? null;
					if (next) placeForTarget(next);
					else hide();
					return;
				}
				placeFromElement(under, pointer.y);
			});
		};

		host.addEventListener("pointermove", onMove);
		host.addEventListener("pointerdown", onDown);
		window.addEventListener("pointerup", onUp);
		host.addEventListener("pointerleave", onLeave);
		window.addEventListener("scroll", onScroll, { capture: true, passive: true });
		window.addEventListener("resize", onScroll);
		return () => {
			host.removeEventListener("pointermove", onMove);
			host.removeEventListener("pointerdown", onDown);
			window.removeEventListener("pointerup", onUp);
			host.removeEventListener("pointerleave", onLeave);
			window.removeEventListener("scroll", onScroll, { capture: true });
			window.removeEventListener("resize", onScroll);
			if (frame) cancelAnimationFrame(frame);
		};
	}, [host, latest]);

	const handleClick = () => {
		const target = activeTargetRef.current;
		if (target) onFocusFrom(target);
	};

	if (!placement) return null;
	return (
		<>
			{placement.bridgeLeft === null ? null : (
				<span
					aria-hidden="true"
					data-focus-rail-part=""
					data-qa-id={`${qaId}-bridge`}
					className="absolute z-10"
					style={{
						top: placement.bridgeTop,
						height: placement.bridgeHeight,
						left: placement.bridgeLeft,
						width: placement.railLeft + RAIL_SIZE - placement.bridgeLeft,
					}}
				/>
			)}
			<div
				data-focus-rail-part=""
				data-qa-id={qaId}
				className="absolute z-10"
				style={{
					top: placement.top,
					left: placement.railLeft,
					width: RAIL_SIZE,
					height: RAIL_SIZE,
				}}
			>
				{/* The tooltip slides in over the button; taking the pointer, it would read as leaving the host. */}
				<Tooltip disableHoverablePopup>
					<TooltipTrigger
						render={
							<button
								type="button"
								aria-label="Read from here"
								data-qa-id={`${qaId}-button`}
								onClick={handleClick}
								className="group flex size-full items-center justify-center rounded-full p-[3px] outline-none"
							/>
						}
					>
						<span className="bg-popover border-border-subtle text-muted-foreground group-hover:text-foreground group-hover:bg-state-hover group-focus-visible:ring-ring/50 flex size-full items-center justify-center rounded-full border shadow-sm group-focus-visible:ring-2">
							<BookOpenIcon aria-hidden="true" className="size-3.5" />
						</span>
					</TooltipTrigger>
					<TooltipContent side="left" className="pointer-events-none flex items-center gap-2">
						Read from here
						{shortcut ? <Kbd>{shortcut}</Kbd> : null}
					</TooltipContent>
				</Tooltip>
			</div>
		</>
	);
}
