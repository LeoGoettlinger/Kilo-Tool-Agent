import { useRef, useState } from "react";
import {
	ActivityIcon,
	BlocksIcon,
	CameraIcon,
	PanelRightIcon,
	RotateCcwIcon,
	type LucideIcon,
} from "lucide-react";

import { Button } from "@kilo-desktop/ui/components/button";
import { Label } from "@kilo-desktop/ui/components/label";
import { ResizableHandle } from "@kilo-desktop/ui/components/resizable";
import { Switch } from "@kilo-desktop/ui/components/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kilo-desktop/ui/components/tabs";
import { cn } from "@kilo-desktop/ui/lib/utils";

import type { ActivityEntry } from "./activity-log";
import { MAP_COLORS } from "./DomainMapScene";
import { usersOf, type DomainMap, type MapDomain } from "./model";
import { ActivityLine, Legend, MapCounts, MapStage } from "./parts";
import {
	effectiveMapPreferences,
	mapPreferences,
	useMapPreferences,
	type MapPreferencesState,
} from "./preferences";
import { useLiveDomainMap } from "./useLiveDomainMap";

type SectionToggleKey = keyof Pick<MapPreferencesState, "showRuntime" | "showAssembly">;

type Switchable = keyof Pick<
	MapPreferencesState,
	| "live"
	| "showState"
	| "includeUnprovided"
	| "rotate"
	| "showPlugins"
	| "showPoints"
	| "showFeeds"
	| "showUses"
	| "showCopies"
	| "onlyActive"
>;

interface SwitchOption {
	readonly id: string;
	readonly key: Switchable;
	readonly label: string;
	readonly hint: string;
	/** Only applies when Runtime (domain objects) is enabled. */
	readonly requiresRuntime?: boolean;
}

interface SwitchSubgroup {
	readonly label?: string;
	readonly switches: readonly SwitchOption[];
}

interface SwitchSection {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly icon: LucideIcon;
	readonly toggleKey?: SectionToggleKey;
	readonly groups: readonly SwitchSubgroup[];
}

const DISPLAY_SECTIONS: readonly SwitchSection[] = [
	{
		id: "runtime",
		title: "Runtime",
		description: "Domain objects and live traffic between them.",
		icon: ActivityIcon,
		toggleKey: "showRuntime",
		groups: [
			{
				label: "Lines",
				switches: [
					{
						id: "uses",
						key: "showUses",
						label: "Subscriptions",
						hint: "Live listeners between domain objects, views, and plugins",
					},
					{
						id: "copies",
						key: "showCopies",
						label: "Copied",
						hint: "Main-process domain objects mirrored into this window",
					},
					{
						id: "only-active",
						key: "onlyActive",
						label: "Only active",
						hint: "Hide resting subscription lines until traffic flows",
					},
				],
			},
			{
				label: "Traffic",
				switches: [
					{
						id: "animate",
						key: "live",
						label: "Live",
						hint: "Stream animated pulses and record activity",
					},
					{
						id: "state",
						key: "showState",
						label: "State changes",
						hint: "Include state updates alongside named events",
					},
				],
			},
		],
	},
	{
		id: "plugins",
		title: "Plugins",
		description: "How plugins wire the application at startup.",
		icon: BlocksIcon,
		toggleKey: "showAssembly",
		groups: [
			{
				switches: [
					{
						id: "plugins",
						key: "showPlugins",
						label: "Platforms",
						hint: "Delivery platforms in each process",
					},
					{
						id: "points",
						key: "showPoints",
						label: "Extension points",
						hint: "Slots plugins expose for others to extend",
					},
					{
						id: "contributions",
						key: "showFeeds",
						label: "Contributions",
						hint: "Lines from plugins to the extension points they contribute to",
					},
					{
						id: "unprovided",
						key: "includeUnprovided",
						label: "Not provided",
						hint: "Declared domain objects currently inactive",
						requiresRuntime: true,
					},
				],
			},
		],
	},
	{
		id: "camera",
		title: "Camera",
		description: "3D viewport motion.",
		icon: CameraIcon,
		groups: [
			{
				switches: [
					{
						id: "rotate",
						key: "rotate",
						label: "Auto-rotate",
						hint: "Gently orbit around the scene",
					},
				],
			},
		],
	},
];

/** The narrowest the inspector sidebar, and the map beside it, can be dragged. */
const MIN_LOG_WIDTH = 220;
const MIN_MAP_WIDTH = 240;

/**
 * The inspector sidebar's width, dragged from its splitter on its left edge
 * and kept in this window's map preferences. The handle reports travel since
 * the drag started and keeps its pointerdown-time callback, so `width` there
 * is the drag-start width; the map keeps at least MIN_MAP_WIDTH.
 */
function useLogWidth() {
	const row = useRef<HTMLDivElement>(null);
	const { logWidth } = useMapPreferences();
	const resize = (delta: number) => {
		const room = Math.max(
			MIN_LOG_WIDTH,
			(row.current?.offsetWidth ?? Number.POSITIVE_INFINITY) - MIN_MAP_WIDTH,
		);
		const next = Math.min(Math.max(Math.min(logWidth, room) - delta, MIN_LOG_WIDTH), room);
		mapPreferences.set({ logWidth: Math.round(next) });
	};
	return { row, width: logWidth, resize };
}

function ToggleRow({
	id,
	label,
	hint,
	checked,
	disabled = false,
	onChange,
}: {
	readonly id: string;
	readonly label: string;
	readonly hint: string;
	readonly checked: boolean;
	readonly disabled?: boolean;
	readonly onChange: (checked: boolean) => void;
}) {
	return (
		<Label
			className={cn(
				"flex items-center justify-between gap-3 py-1 font-normal",
				disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
			)}
		>
			<span className="min-w-0">
				<span className="text-foreground block text-xs font-medium">{label}</span>
				<span className="text-muted-foreground block text-[11px] leading-snug">{hint}</span>
			</span>
			<Switch
				size="sm"
				checked={checked}
				disabled={disabled}
				onCheckedChange={onChange}
				data-qa-id={`domain-map-${id}`}
			/>
		</Label>
	);
}

function DisplayControls({ preferences }: { readonly preferences: MapPreferencesState }) {
	return (
		<div
			className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
			data-qa-id="domain-map-display"
		>
			{DISPLAY_SECTIONS.map((section) => {
				const toggleKey = section.toggleKey;
				const enabled = toggleKey ? preferences[toggleKey] : true;
				const Icon = section.icon;
				return (
					<section
						key={section.id}
						aria-label={section.title}
						data-qa-id={`domain-map-section-${section.id}`}
						className="bg-card/40 overflow-hidden rounded-lg border"
					>
						<div className="bg-muted/50 border-b px-3 py-2">
							<div className="flex min-h-4.5 items-center justify-between gap-3">
								<div className="flex min-w-0 items-center gap-1.5">
									<Icon aria-hidden="true" className="text-muted-foreground size-3.5 shrink-0" />
									<h3 className="text-foreground text-[11px] font-semibold tracking-wider uppercase">
										{section.title}
									</h3>
								</div>
								{toggleKey ? (
									<Switch
										checked={enabled}
										onCheckedChange={(on) => mapPreferences.set({ [toggleKey]: on })}
										aria-label={section.title}
										data-qa-id={`domain-map-section-${section.id}-toggle`}
									/>
								) : null}
							</div>
							<p className="text-muted-foreground mt-1 text-[11px] leading-snug">
								{section.description}
							</p>
						</div>
						<div className="flex flex-col gap-2 px-3 py-2">
							{section.groups.map((group) => (
								<div key={group.label ?? section.id} className="flex flex-col gap-1">
									{group.label ? (
										<span className="text-muted-foreground/80 mt-0.5 text-[10px] font-medium tracking-wide uppercase">
											{group.label}
										</span>
									) : null}
									{group.switches.map(({ id, key, label, hint, requiresRuntime }) => (
										<ToggleRow
											key={id}
											id={id}
											label={label}
											hint={hint}
											checked={preferences[key]}
											disabled={!enabled || (Boolean(requiresRuntime) && !preferences.showRuntime)}
											onChange={(on) => mapPreferences.set({ [key]: on })}
										/>
									))}
								</div>
							))}
						</div>
					</section>
				);
			})}
		</div>
	);
}

function SelectedDomain({
	domain,
	map,
	onClose,
}: {
	readonly domain: MapDomain;
	readonly map: DomainMap;
	readonly onClose: () => void;
}) {
	const users = usersOf(map, domain.id);
	return (
		<section
			className="flex shrink-0 flex-col gap-1.5 border-b p-3"
			data-qa-id="domain-map-selected"
		>
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0">
					<h3 className="truncate font-mono text-xs font-medium" title={domain.id}>
						{domain.id}
					</h3>
					<p className="text-muted-foreground text-xs">
						Shipped by {domain.owner}, lives in {domain.process === "main" ? "main" : "this window"}
					</p>
				</div>
				<Button variant="ghost" size="xs" onClick={onClose} data-qa-id="domain-map-deselect">
					Close
				</Button>
			</div>
			{domain.description ? <p className="text-xs">{domain.description}</p> : null}
			<p className="text-muted-foreground text-xs" data-qa-id="domain-map-selected-users">
				{users.length ? `Subscribers: ${users.join(", ")}` : "No live subscribers."}
			</p>
			<p className="text-muted-foreground text-xs">
				Events: {domain.events.length ? domain.events.join(", ") : "none"}
			</p>
			{map.mirrors.some((mirror) => mirror.domainId === domain.id) ? (
				<p className="text-muted-foreground text-xs" data-qa-id="domain-map-selected-mirror">
					<span style={{ color: MAP_COLORS.mirror }}>Mirrored into this window.</span> The window's
					kernel keeps a copy in step with main; method calls go back to main.
				</p>
			) : null}
		</section>
	);
}

function LiveLog({
	entries,
	filter,
	onPick,
}: {
	readonly entries: readonly ActivityEntry[];
	readonly filter: string | null;
	readonly onPick: (domainId: string) => void;
}) {
	const shown = filter ? entries.filter((entry) => entry.domainId === filter) : entries;
	return (
		<section className="flex min-h-0 flex-1 flex-col">
			<h3 className="border-b px-3 py-1.5 text-xs font-medium">
				Live activity{filter ? " for the selected object" : ""}
			</h3>
			<ol className="min-h-0 flex-1 overflow-y-auto" data-qa-id="domain-map-log">
				{shown.length === 0 ? (
					<li className="text-muted-foreground px-3 py-2 text-xs">Waiting for activity…</li>
				) : null}
				{shown.map((entry) => (
					<li key={entry.id} className="border-b last:border-b-0">
						<button
							type="button"
							className="hover:bg-muted flex w-full flex-col gap-0.5 px-3 py-1.5 text-left text-xs"
							onClick={() => onPick(entry.domainId)}
							data-qa-id="domain-map-log-entry"
						>
							<ActivityLine entry={entry} />
							{entry.payload ? (
								<span className="text-muted-foreground truncate font-mono">{entry.payload}</span>
							) : null}
						</button>
					</li>
				))}
			</ol>
		</section>
	);
}

/**
 * The Domain Map, in kilo.shell's right sidebar so it can be watched beside
 * whatever the person is doing: the app as domain objects. Each plugin is a
 * platform in the process it runs in, carrying the domain objects it owns
 * and the extension points it offers; a line runs from a domain object to
 * each plugin that declares it uses it, and from each contributor to a
 * point. Every state change and event of the domain objects this window can
 * see travels down those lines as it happens. Lines are what plugins
 * declare (their manifests), not who actually listens: the kernel doesn't
 * tell plugins that.
 */
export function DomainMapPanel() {
	const preferences = useMapPreferences();
	const effective = effectiveMapPreferences(preferences);
	const [selected, setSelected] = useState<string | null>(null);
	const { canvasRef, scene, failure, map, entries } = useLiveDomainMap({
		selected,
		onSelect: setSelected,
	});
	const selectedDomain = map.domains.find((domain) => domain.id === selected) ?? null;
	const { row, width: logWidth, resize: resizeLog } = useLogWidth();

	return (
		<div className="flex min-h-0 flex-1 flex-col" data-qa-id="domain-map-panel">
			<div ref={row} className="flex min-h-0 flex-1">
				<MapStage canvasRef={canvasRef} failure={failure} className="min-h-[280px] flex-1">
					<MapCounts
						map={map}
						showDomains={effective.showDomains}
						showPlugins={effective.showPlugins}
						showFeeds={effective.showFeeds}
					/>
					<div className="absolute top-2 right-2 flex items-center gap-1">
						<Button
							variant="ghost"
							size="icon-xs"
							className="text-white/75 hover:bg-white/10 hover:text-white"
							title="Reset camera"
							aria-label="Reset camera"
							disabled={!scene}
							onClick={() => scene?.resetCamera()}
							data-qa-id="domain-map-reset"
						>
							<RotateCcwIcon />
						</Button>
						<Button
							variant="ghost"
							size="icon-xs"
							className="text-white/75 hover:bg-white/10 hover:text-white"
							title={preferences.showLog ? "Hide inspector" : "Show inspector"}
							aria-label={preferences.showLog ? "Hide inspector" : "Show inspector"}
							aria-pressed={preferences.showLog}
							onClick={() => mapPreferences.set({ showLog: !preferences.showLog })}
							data-qa-id="domain-map-log-toggle"
						>
							<PanelRightIcon />
						</Button>
					</div>
					<Legend
						map={map}
						showDomains={effective.showDomains}
						showUses={effective.showUses}
						showCopies={effective.showCopies}
						showFeeds={effective.showFeeds}
					/>
				</MapStage>
				{preferences.showLog ? (
					<aside
						className="relative flex shrink-0 flex-col border-l"
						style={{ width: logWidth, maxWidth: `calc(100% - ${MIN_MAP_WIDTH}px)` }}
						data-qa-id="domain-map-side"
					>
						<ResizableHandle
							ariaLabel="Resize inspector"
							className="right-auto -left-1"
							onResize={resizeLog}
							qaId="domain-map-log-resize"
						/>
						<Tabs
							value={preferences.sideTab}
							onValueChange={(value) => {
								if (value === "display" || value === "activity") {
									mapPreferences.set({ sideTab: value });
								}
							}}
							className="min-h-0 flex-1 gap-0"
						>
							<TabsList variant="line" className="w-full shrink-0 border-b px-2">
								<TabsTrigger
									value="display"
									className="text-xs"
									data-qa-id="domain-map-tab-display"
								>
									Display
								</TabsTrigger>
								<TabsTrigger
									value="activity"
									className="text-xs"
									data-qa-id="domain-map-tab-activity"
								>
									Activity
								</TabsTrigger>
							</TabsList>
							<TabsContent value="display" className="flex min-h-0 flex-1 flex-col">
								<DisplayControls preferences={preferences} />
							</TabsContent>
							<TabsContent value="activity" className="flex min-h-0 flex-1 flex-col">
								{selectedDomain ? (
									<SelectedDomain
										domain={selectedDomain}
										map={map}
										onClose={() => setSelected(null)}
									/>
								) : (
									<p
										className="text-muted-foreground shrink-0 border-b px-3 py-2 text-xs"
										data-qa-id="domain-map-hint"
									>
										Drag to orbit, scroll to zoom. Click a domain object to inspect it; hover
										anything for details.
									</p>
								)}
								<LiveLog
									entries={entries}
									filter={selectedDomain?.id ?? null}
									onPick={setSelected}
								/>
							</TabsContent>
						</Tabs>
					</aside>
				) : null}
			</div>
		</div>
	);
}
