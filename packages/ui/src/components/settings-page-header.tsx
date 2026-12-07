import {
	createContext,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ComponentProps,
	type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useStableValue } from "@kilo-desktop/ui/hooks/use-stable";
import { scrollIntoNearestView } from "@kilo-desktop/ui/lib/scroll-into-view";

export type SettingsSectionInfo = {
	title: string;
	description?: ReactNode;
};

const SettingsSectionContext = createContext<SettingsSectionInfo | null>(null);

/** Shell-only: supplies the mounted section's manifest title and description. */
export const SettingsSectionProvider = SettingsSectionContext.Provider;

export type SettingsHeaderSlots = {
	/** Where the current page's title (and a badge beside it) goes: the breadcrumbs' last crumb. */
	title: HTMLElement | null;
	/** Atop the page's content. */
	description: HTMLElement | null;
	actions: HTMLElement | null;
};

const SettingsHeaderSlotsContext = createContext<SettingsHeaderSlots | null>(null);

/**
 * Shell-only: the Settings modal's header. With it, `SettingsPageHeader`
 * renders into the modal header instead of atop the page.
 */
export const SettingsHeaderSlotsProvider = SettingsHeaderSlotsContext.Provider;

/**
 * Page header for a settings section. Every section renders one as the first
 * child of its root, so all settings pages share one heading style. Title and
 * description default to the section's manifest entry; pass them to override
 * (a drill-down view), or pass `description={null}` to hide the default.
 * `leading` renders left of the title (a back button), `children` beside it
 * (a badge), and `actions` on the right (page-level buttons).
 *
 * In the Settings modal it renders into the modal's frame instead: the title
 * becomes the breadcrumbs' last crumb, the description and actions head the
 * page in one row, and `leading` is left out since the breadcrumbs lead back.
 */
export function SettingsPageHeader({
	title,
	description,
	titleQaId = "settings-section-heading",
	descriptionQaId = "settings-section-description",
	leading,
	actions,
	children,
}: {
	title?: string | undefined;
	description?: ReactNode;
	titleQaId?: string | undefined;
	descriptionQaId?: string | undefined;
	leading?: ReactNode;
	actions?: ReactNode;
	children?: ReactNode;
}) {
	const section = useContext(SettingsSectionContext);
	const slots = useContext(SettingsHeaderSlotsContext);
	const displayedTitle = title ?? section?.title;
	const displayedDescription = description === undefined ? section?.description : description;
	const descriptionTitle =
		typeof displayedDescription === "string" ? displayedDescription : undefined;

	if (slots) {
		return (
			<>
				{slots.title
					? createPortal(
							<>
								<h1 className="min-w-0 truncate" data-qa-id={titleQaId}>
									{displayedTitle}
								</h1>
								{children}
							</>,
							slots.title,
						)
					: null}
				{slots.description && displayedDescription
					? createPortal(
							<p data-qa-id={descriptionQaId}>{displayedDescription}</p>,
							slots.description,
						)
					: null}
				{slots.actions && actions
					? createPortal(
							<div className="flex items-center gap-2" data-qa-id="settings-section-actions">
								{actions}
							</div>,
							slots.actions,
						)
					: null}
			</>
		);
	}

	return (
		<header className="flex min-w-0 shrink-0 items-start justify-between gap-3">
			<div className="min-w-0">
				<div className="flex min-w-0 items-center gap-2">
					{leading}
					<h1 className="truncate text-base font-semibold tracking-tight" data-qa-id={titleQaId}>
						{displayedTitle}
					</h1>
					{children}
				</div>
				{displayedDescription ? (
					<p
						className="text-muted-foreground mt-0.5 truncate text-sm leading-snug"
						data-qa-id={descriptionQaId}
						title={descriptionTitle}
					>
						{displayedDescription}
					</p>
				) : null}
			</div>
			{actions ? (
				<div className="flex shrink-0 items-center gap-2" data-qa-id="settings-section-actions">
					{actions}
				</div>
			) : null}
		</header>
	);
}

export type SettingsTargetState = {
	/** The `kilo.shell/setting` contribution key Settings was opened to, if any. */
	target: string | null;
	/** Called once the target's row has been scrolled to. */
	onReached: () => void;
};

const NO_TARGET: SettingsTargetState = { target: null, onReached: () => {} };
const SettingsTargetContext = createContext<SettingsTargetState>(NO_TARGET);

/** Shell-only: supplies the setting Settings search (or `openSettings`) jumped to. */
export const SettingsTargetProvider = SettingsTargetContext.Provider;

// An outline, so the flash works over any row background and leaves its layout alone.
const RING = { outlineStyle: "solid", outlineWidth: "2px", outlineOffset: "-2px" };
const HIGHLIGHT: Keyframe[] = [
	{ ...RING, outlineColor: "var(--color-ring)" },
	{ ...RING, outlineColor: "var(--color-ring)", offset: 0.6 },
	{ ...RING, outlineColor: "transparent" },
];
const FOCUSABLE =
	'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Marks the row a `kilo.shell/setting` lives in, by its contribution key
 * (`kilo.shell/theme`): spread the result on the row's root element. When
 * Settings is opened to that setting, the row scrolls into view, flashes, and
 * its first control takes focus.
 */
export function useSettingsTarget(setting: string) {
	const { target, onReached } = useContext(SettingsTargetContext);
	const [element, setElement] = useState<HTMLElement | null>(null);
	useEffect(() => {
		if (!element || target !== setting) return;
		const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
		scrollIntoNearestView(element, { block: "center" });
		element.animate(HIGHLIGHT, { duration: reduceMotion ? 1 : 2000, easing: "ease-out" });
		element.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
		onReached();
	}, [element, target, setting, onReached]);
	return { ref: setElement, "data-setting": setting } as const;
}

/** A `<div>` marking the row a `kilo.shell/setting` lives in; see `useSettingsTarget`. */
export function SettingsTarget({ setting, ...props }: ComponentProps<"div"> & { setting: string }) {
	return <div {...props} {...useSettingsTarget(setting)} />;
}

export type SettingsCrumb = {
	label: string;
	/** Goes back to this step; the last crumb (the current page) needs none. */
	onSelect?: () => void;
};

export type SettingsTrail = {
	/** Steps below the section, the current page last. */
	crumbs: readonly SettingsCrumb[];
	/** Goes back to the section's own page; the shell navigates to it when absent. */
	onSectionSelect?: () => void;
};

/** Shell-only: where the mounted section reports the steps it has drilled into. */
export type SettingsTrailStore = {
	get: () => SettingsTrail | null;
	set: (trail: SettingsTrail | null) => void;
	subscribe: (listener: () => void) => () => void;
};

export function createSettingsTrailStore(): SettingsTrailStore {
	let trail: SettingsTrail | null = null;
	const listeners = new Set<() => void>();
	return {
		get: () => trail,
		set: (next) => {
			trail = next;
			for (const listener of listeners) listener();
		},
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}

const SettingsTrailContext = createContext<SettingsTrailStore | null>(null);

/** Shell-only: collects the breadcrumbs a section adds below its own. */
export const SettingsTrailProvider = SettingsTrailContext.Provider;

/**
 * Adds the steps a section has drilled into (an environment, a catalog
 * model) to the Settings breadcrumbs, below the section's own crumb. Pass
 * `[]` on the section's top page. Crumb handlers may change every render;
 * the breadcrumbs always call the latest.
 */
export function useSettingsBreadcrumbs(
	crumbs: readonly SettingsCrumb[],
	options: { onSectionSelect?: () => void } = {},
): void {
	const store = useContext(SettingsTrailContext);
	const latest = useRef({ crumbs, options });
	useLayoutEffect(() => {
		latest.current = { crumbs, options };
	});
	// What the breadcrumbs show (labels, and which crumbs can be chosen), kept
	// by content so new handler identities don't re-register the trail.
	const shape = useStableValue(
		{
			crumbs: crumbs.map((crumb) => ({ label: crumb.label, selectable: !!crumb.onSelect })),
			sectionSelectable: !!options.onSectionSelect,
		},
		(previous, next) => JSON.stringify(previous) === JSON.stringify(next),
	);
	useLayoutEffect(() => {
		if (!store) return;
		store.set({
			crumbs: shape.crumbs.map((crumb, index) =>
				crumb.selectable
					? { label: crumb.label, onSelect: () => latest.current.crumbs[index]?.onSelect?.() }
					: { label: crumb.label },
			),
			...(shape.sectionSelectable
				? { onSectionSelect: () => latest.current.options.onSectionSelect?.() }
				: {}),
		});
		return () => store.set(null);
	}, [store, shape]);
}
