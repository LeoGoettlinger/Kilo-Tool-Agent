import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { PuzzleIcon } from "lucide-react";

import {
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarSearch,
} from "@kilo-desktop/ui/components/sidebar";
import { cn } from "@kilo-desktop/ui/lib/utils";

import type { SettingsSectionImplementation } from "../../contracts";
import { searchSettings, useSearchableSettings } from "./search";
import {
	useSettingsGroups,
	useSettingsSections,
	type SettingsSectionContribution,
} from "./sections";

const NAV_ITEM = "[data-settings-nav-item]";

function sectionIcon(section: SettingsSectionContribution) {
	return (section.implementation as SettingsSectionImplementation | undefined)?.icon ?? PuzzleIcon;
}

function isEditable(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target.closest("input, textarea, select") !== null)
	);
}

/** `/` or Mod+F focuses the search, unless the keys are typing somewhere. */
function useSearchShortcut(input: React.RefObject<HTMLInputElement | null>) {
	useEffect(() => {
		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (event.defaultPrevented || event.altKey || event.shiftKey) return;
			const find = event.key === "f" && (event.metaKey || event.ctrlKey);
			const slash = event.key === "/" && !event.metaKey && !event.ctrlKey;
			if (!find && !(slash && !isEditable(event.target))) return;
			// Another dialog over Settings (the palette, a confirmation) keeps its keys.
			const settings = input.current?.closest("[data-slot=dialog-content]");
			const active = document.activeElement;
			if (active && active !== document.body && !settings?.contains(active)) return;
			event.preventDefault();
			input.current?.focus();
			input.current?.select();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [input]);
}

/** Up and Down move between the search and the rail's entries; Home and End jump to the ends. */
function moveFocus(event: KeyboardEvent<HTMLElement>, input: HTMLInputElement | null) {
	if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
	const items = [...event.currentTarget.querySelectorAll<HTMLElement>(NAV_ITEM)];
	if (items.length === 0) return;
	const fromInput = event.target === input;
	if (fromInput && (event.key === "Home" || event.key === "End")) return;
	const index = items.indexOf(event.target as HTMLElement);
	event.preventDefault();
	if (event.key === "Home") return items[0]!.focus();
	if (event.key === "End") return items.at(-1)!.focus();
	if (event.key === "ArrowDown")
		return items[fromInput ? 0 : Math.min(index + 1, items.length - 1)]!.focus();
	if (index <= 0) return input?.focus();
	items[index - 1]!.focus();
}

/**
 * The Settings modal's rail: search, matching settings while searching, and
 * the sections plugins contribute, grouped by category. Below `md` it is an
 * icon rail that expands over the content while it has focus.
 */
export function SettingsSidebar() {
	const sections = useSettingsSections();
	const searchable = useSearchableSettings(sections);
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	const input = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState("");
	const [focusWithin, setFocusWithin] = useState(false);
	useSearchShortcut(input);

	const needle = query.trim().toLowerCase();
	const filtered =
		needle === ""
			? sections
			: sections.filter((section) => section.metadata.title.toLowerCase().includes(needle));
	const groups = useSettingsGroups(filtered);
	const results = searchSettings(query, searchable);
	const [searchFocused, setSearchFocused] = useState(false);
	// Expanded while searching; choosing an entry collapses it to show the page.
	const expanded = searchFocused || (focusWithin && query.trim() !== "");
	const collapse = () => setFocusWithin(false);
	// Labels are hidden in the compact rail unless it's expanded.
	const compactHidden = expanded ? undefined : "max-md:sr-only";
	const onBlur = (event: FocusEvent<HTMLElement>) => {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusWithin(false);
	};

	return (
		<nav
			aria-label="Settings"
			className={cn(
				"bg-muted/40 flex w-60 shrink-0 flex-col border-r px-2 pt-2 pb-2 max-md:w-14",
				expanded &&
					"max-md:bg-background max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-10 max-md:w-full",
			)}
			onFocus={() => setFocusWithin(true)}
			onBlur={onBlur}
			onKeyDown={(event) => moveFocus(event, input.current)}
			data-qa-id="settings-sidebar"
		>
			{sections.length > 0 ? (
				<div className="mb-1 [&_[data-sidebar=search]]:gap-2">
					<SidebarSearch
						ref={input}
						value={query}
						onChange={(event) => setQuery(event.currentTarget.value)}
						onFocus={() => setSearchFocused(true)}
						onBlur={() => setSearchFocused(false)}
						onKeyDown={(event) => {
							// The modal leaves Esc in a search with text alone, so it clears the search.
							if (event.key === "Escape" && query !== "") setQuery("");
						}}
						aria-label="Search settings"
						placeholder="Search settings"
						className={cn(!expanded && "max-md:placeholder:text-transparent")}
						data-settings-search=""
						data-qa-id="settings-search"
					/>
				</div>
			) : null}
			{results.length > 0 || filtered.length > 0 ? (
				<div
					className="scroll-fade-y -mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pb-0.5"
					data-qa-id="settings-section-nav"
					aria-label="Settings sections"
				>
					{results.length > 0 ? (
						<div className="flex flex-col gap-px" data-qa-id="settings-results">
							<SidebarGroupLabel
								className={cn(
									"text-sidebar-foreground/60 h-7 px-2 text-sm font-medium",
									compactHidden,
								)}
							>
								Settings
							</SidebarGroupLabel>
							<SidebarMenu className="gap-px">
								{results.map(({ setting, section }) => {
									const Icon = sectionIcon(section);
									return (
										<SidebarMenuItem key={setting.key}>
											<SidebarMenuButton
												render={
													<Link to={`/settings/${section.id}`} search={{ setting: setting.key }} />
												}
												className="h-auto min-h-8 gap-2 rounded-lg py-1.5"
												onClick={collapse}
												data-settings-nav-item=""
												data-qa-id={`settings-result-${setting.key}`}
											>
												<Icon />
												<span className={cn("flex min-w-0 flex-col", compactHidden)}>
													<span className="truncate">{setting.metadata.title}</span>
													<span className="text-muted-foreground truncate text-xs">
														{section.metadata.title}
													</span>
												</span>
											</SidebarMenuButton>
										</SidebarMenuItem>
									);
								})}
							</SidebarMenu>
						</div>
					) : null}
					{groups.map((category) => (
						<div key={category.key} className="flex flex-col gap-px">
							<SidebarGroupLabel
								className={cn(
									"text-sidebar-foreground/60 h-7 px-2 text-sm font-medium",
									compactHidden,
								)}
								data-qa-id={`settings-group-${category.id}`}
							>
								{category.title}
							</SidebarGroupLabel>
							<SidebarMenu className="gap-px">
								{category.sections.map((section) => {
									const Icon = sectionIcon(section);
									return (
										<SidebarMenuItem key={section.key}>
											<SidebarMenuButton
												isActive={pathname === `/settings/${section.id}`}
												render={<Link to={`/settings/${section.id}`} />}
												className="gap-2 rounded-lg"
												onClick={collapse}
												data-settings-nav-item=""
												data-qa-id={`settings-section-${section.id}`}
											>
												<Icon />
												<span className={compactHidden}>{section.metadata.title}</span>
											</SidebarMenuButton>
										</SidebarMenuItem>
									);
								})}
							</SidebarMenu>
						</div>
					))}
				</div>
			) : null}
			{needle !== "" && results.length === 0 && filtered.length === 0 ? (
				<p
					className={cn("text-muted-foreground px-2 py-1 text-sm", compactHidden)}
					data-qa-id="settings-search-empty"
				>
					No settings match “{query.trim()}”.
				</p>
			) : null}
		</nav>
	);
}
