import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { SettingsIcon } from "lucide-react";

import type { Contribution } from "@kilo-desktop/kernel";
import {
	RenderContribution,
	useContextKey,
	useDomainObjectState,
	useExclusive,
	useExtensions,
} from "@kilo-desktop/kernel/web";
import { Button } from "@kilo-desktop/ui/components/button";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarInset,
	SidebarProvider,
	useSidebar,
} from "@kilo-desktop/ui/components/sidebar";
import { Toaster } from "@kilo-desktop/ui/components/sonner";

import {
	LeftSidebar,
	Main,
	SidebarNotice,
	Theme,
	TopBarAction,
	TopBarTitle,
} from "../../contracts";
// Other areas' UI the frame places: the account entry, onboarding and shortcut search sync.
import { SidebarAccount } from "../account/SidebarAccount";
import { OnboardingHost } from "../onboarding";
import { ShortcutSettingsBridge } from "../settings";
import { CommandPalette } from "./CommandPalette";
import { DialogsHost } from "./DialogsHost";
import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog";
import { NotificationToasts, SidebarNotices } from "./Notifications";
import { RightSidebar } from "./RightSidebar";
import { StatusBar } from "./StatusBar";
import { TakeoverHost } from "./TakeoverHost";
import { TopBar } from "./TopBar";
import { useShellUi, useShownTakeover } from "./ui-state";

/** Clears macOS traffic lights (x:16, 14px lights, 8px gaps = 74px) plus a 10px gap. */
const MAC_DESKTOP_SIDEBAR_TOGGLE_LEFT = "84px";
const DEFAULT_SIDEBAR_TOGGLE_LEFT = "0.75rem";
/** Width reserved right of the toggle's left edge for the toggle. */
const SIDEBAR_TOGGLE_CLEARANCE = "2.25rem";

/** `--shell-toast-bottom` is set on the frame; narrow windows (sonner's mobile layout) use it too. */
const TOAST_OFFSET = { bottom: "var(--shell-toast-bottom)" } as const;

const selectMode = (state: { mode: "light" | "dark" }) => state.mode;
const NO_ACTIONS: readonly Contribution<typeof TopBarAction>[] = [];

function isSettingsPath(pathname: string): boolean {
	return pathname === "/settings" || pathname.startsWith("/settings/");
}

/** Lets commands (outside React) toggle the sidebar while the frame is mounted. */
function SidebarToggleBridge() {
	const ui = useShellUi();
	const { toggleSidebar } = useSidebar();
	useEffect(() => ui.registerSidebarToggle(toggleSidebar), [ui, toggleSidebar]);
	return null;
}

function SettingsButton() {
	return (
		<Button
			variant="ghost"
			size="icon"
			aria-label="Settings"
			className="text-muted-foreground shrink-0"
			nativeButton={false}
			render={<Link to="/settings" />}
			data-qa-id="nav-settings"
		>
			<SettingsIcon />
		</Button>
	);
}

/**
 * The window frame: the left sidebar (navigator, then notices and the
 * account entry), top bar, the main pane, the status bar and the right
 * sidebar, plus the window's take-over, dialogs, toasts and onboarding.
 * Settings is a modal routed over the home view, so the frame shows the home
 * chrome there too. Everything inside comes from contributions to kilo.shell's
 * points.
 */
export function Frame({ children }: { readonly children: ReactNode }) {
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	const main = useRef<HTMLDivElement>(null);
	const navigator = useExclusive(LeftSidebar).winner;
	const notices = useExtensions(SidebarNotice);
	const home = useExclusive(Main).winner;
	const mode = useDomainObjectState(Theme, selectMode) ?? "dark";
	const desktop = useContextKey("kernel/desktop");
	const mac = useContextKey("kernel/mac");
	const desktopMac = desktop && mac;
	// Covered by a take-over: kept mounted (sessions keep running), out of reach.
	const covered = useShownTakeover() !== null;

	const atHome = pathname === "/" || isSettingsPath(pathname);
	const title = atHome ? home?.metadata.title : undefined;
	const titleWinner = useExclusive(TopBarTitle).winner;
	const actionContributions = useExtensions(TopBarAction);
	// The top bar's contributions are about the main area, so they show only over the home view.
	const titleContribution = atHome ? titleWinner : undefined;
	const actions = atHome ? actionContributions : NO_ACTIONS;
	const topBarEmpty = !titleContribution && !title && actions.length === 0;
	const style = {
		"--shell-sidebar-toggle-left": desktopMac
			? MAC_DESKTOP_SIDEBAR_TOGGLE_LEFT
			: DEFAULT_SIDEBAR_TOGGLE_LEFT,
		"--shell-sidebar-toggle-clearance": SIDEBAR_TOGGLE_CLEARANCE,
	} as CSSProperties;

	return (
		<SidebarProvider
			hoverReveal
			keyboardShortcut={false}
			// Toasts sit as far from the bottom as from the right (sonner's 24px), above the status bar while it shows.
			className="app-shell-glass h-svh min-h-0 [--shell-toast-bottom:24px] has-[[data-qa-id=shell-status-bar]>[data-slot=status-group]>*]:[--shell-toast-bottom:calc(3rem+24px)]"
			style={style}
		>
			<SidebarToggleBridge />
			<Sidebar
				collapsible="offcanvas"
				className="group-data-[transient=true]:bg-sidebar! h-svh bg-transparent! group-data-[side=left]:border-r-0 group-data-[transient=true]:shadow-xl [&_[data-sidebar=sidebar]]:bg-transparent"
				data-qa-id="app-sidebar"
				inert={covered}
				aria-hidden={covered || undefined}
			>
				{/* Titlebar plus the pane gutter, so sidebar content starts level with the main pane. */}
				<SidebarHeader
					className="relative h-[calc(var(--shell-titlebar-height)+0.5rem)] shrink-0 p-0"
					data-qa-id="sidebar-titlebar"
				>
					{/* Keep the drag surface clear of the fixed navigation toggle. */}
					<div
						className="drag-region titlebar-row absolute top-0 right-0"
						style={{
							left: "calc(var(--shell-sidebar-toggle-left) + var(--shell-sidebar-toggle-clearance))",
						}}
					/>
				</SidebarHeader>
				<SidebarContent>
					<div className="contents" data-qa-id="app-sidebar-primary">
						{navigator ? (
							<div className="flex min-h-0 flex-1 flex-col gap-2 px-2">
								<RenderContribution contribution={navigator} />
							</div>
						) : null}
					</div>
				</SidebarContent>
				<SidebarFooter
					role="group"
					aria-label="Account and settings"
					className="gap-2 px-2 pt-[7px] pb-2"
				>
					<section aria-label="User controls" className="flex flex-col gap-2">
						<SidebarNotices />
						{notices.map((notice) => (
							<RenderContribution key={notice.key} contribution={notice} />
						))}
						<div className="flex min-w-0 items-center">
							<div className="flex min-w-0 flex-1 items-center">
								<SidebarAccount />
							</div>
							<SettingsButton />
						</div>
					</section>
				</SidebarFooter>
			</Sidebar>
			{/* Keep overflow off the inset: Electron ignores drag regions inside overflow:hidden ancestors. */}
			<SidebarInset
				className="h-svh min-h-0 min-w-0 bg-transparent"
				inert={covered}
				aria-hidden={covered || undefined}
				data-covered={covered || undefined}
			>
				<TopBar
					title={title}
					titleContribution={titleContribution}
					actions={actions}
					empty={topBarEmpty}
				/>
				{/*
					The right sidebar sits beside the main area, under the top bar, which keeps the full width.
					--shell-main-inset is the space at the main area's right edge, between its surface and the
					panel: the card's margin (mx-2), or a canvas's own padding (a work session's p-1.5).
				*/}
				<div className="flex min-h-0 min-w-0 flex-1 [--shell-main-inset:--spacing(2)] has-[[data-shell-canvas]:not([hidden]_*)]:[--shell-main-inset:--spacing(1.5)]">
					{/* [data-shell-canvas] is SHELL_CANVAS_ATTRIBUTE, spelled out for Tailwind; one under a `hidden` element doesn't count. */}
					<div
						ref={main}
						data-qa-id="shell-main"
						className="bg-card pane-edge mx-2 mb-2 flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-lg [--pane-surface:var(--color-card)] has-[[data-shell-canvas]:not([hidden]_*)]:m-0 has-[[data-shell-canvas]:not([hidden]_*)]:overflow-visible has-[[data-shell-canvas]:not([hidden]_*)]:rounded-none has-[[data-shell-canvas]:not([hidden]_*)]:bg-transparent has-[[data-shell-canvas]:not([hidden]_*)]:ring-0"
					>
						{children}
					</div>
					<RightSidebar main={main} />
				</div>
				<StatusBar />
			</SidebarInset>
			<CommandPalette />
			<KeyboardShortcutsDialog />
			<ShortcutSettingsBridge />
			<Toaster
				theme={mode}
				position="bottom-right"
				offset={TOAST_OFFSET}
				mobileOffset={TOAST_OFFSET}
				closeButton
			/>
			<NotificationToasts />
			<TakeoverHost />
			<DialogsHost />
			<OnboardingHost />
		</SidebarProvider>
	);
}
