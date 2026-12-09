import { useRef, useState, type ReactNode } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { Switch } from "@kilo-desktop/ui/components/switch";
import {
	READING_BACKGROUND_OPTIONS,
	resolveReadingBackground,
} from "@kilo-desktop/ui/lib/reading/reading-theme";
import {
	COLUMN_WIDTHS,
	COLUMN_WIDTH_LABELS,
	LINE_SPACINGS,
	LINE_SPACING_LABELS,
	TEXT_SIZE_STEP_RANGE,
	type ColumnWidth,
	type LineSpacing,
	type ReadingSettings,
	type ReadingSettingsPatch,
} from "@kilo-desktop/ui/lib/reading/settings";
import { FOCUS_BASE_SIZE, READING_SERIF_FONT } from "@kilo-desktop/ui/lib/reading/typography";
import { cn } from "@kilo-desktop/ui/lib/utils";
import type { ResolvedColorScheme } from "@kilo-desktop/ui/themes/theme-tokens";

import "./reading.css";
import { useFocusLayer, useFocusPortalContainer } from "./focus-context";
import { ReadingPresetsHeader, type ReadingPresetsControl } from "./reading-presets";

export type ReadingSettingName =
	| "background"
	| "dimming"
	| "font"
	| "text-size"
	| "line-spacing"
	| "column-width";

export interface ReadingControlProps {
	readonly settings: ReadingSettings;
	readonly onChange: (patch: ReadingSettingsPatch, setting: ReadingSettingName) => void;
	/** The app's active light/dark scheme, used as the default background when none is chosen. */
	readonly appMode: ResolvedColorScheme;
	/** Saved reading presets, when kilo.shell provides `kilo.shell/reading-presets`. */
	readonly presets?: ReadingPresetsControl;
	readonly onOpenChange?: (open: boolean) => void;
	readonly className?: string;
	/** Prefix for `data-qa-id`s, e.g. "chat-reading". */
	readonly qaId?: string;
}

const SPACING_GAPS: readonly [number, number, number] = [2.5, 4, 5.5];
/** Gap between each edge bar and the 20px-wide icon's border, narrowest column first. */
const WIDTH_INSETS: readonly [number, number, number] = [4.5, 2.75, 1];
const WIDTH_YS = [4.25, 7.25, 10.25] as const;

function SpacingIcon({ step }: { readonly step: LineSpacing }) {
	const gap = SPACING_GAPS[step];
	const mid = 7.25;
	const ys = [mid - gap, mid, mid + gap] as const;
	return (
		<svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="currentColor">
			{ys.map((y) => (
				<rect key={y} x={2} y={y} width={12} height={1.5} rx={0.75} />
			))}
		</svg>
	);
}

/** Text lines between two edge bars; the bars move apart as the column widens. */
function WidthIcon({ step }: { readonly step: ColumnWidth }) {
	const inset = WIDTH_INSETS[step];
	const lineStart = inset + 2.5;
	const lineWidth = 20 - 2 * lineStart;
	return (
		<svg aria-hidden="true" viewBox="0 0 20 16" className="h-4 w-5" fill="currentColor">
			<rect x={inset} y={2.5} width={1.5} height={11} rx={0.75} />
			<rect x={20 - inset - 1.5} y={2.5} width={1.5} height={11} rx={0.75} />
			{WIDTH_YS.map((y) => (
				<rect key={y} x={lineStart} y={y} width={lineWidth} height={1.5} rx={0.75} />
			))}
		</svg>
	);
}

/**
 * Top-right Reading Mode (`Aa`) button and its simplified settings popover:
 * Presets header (save / update / create new / rename / delete), 3 Backgrounds
 * (Light, Sepia, Dark), Dim other paragraphs toggle (fixed 75%), Font
 * (Sans / Serif), Text size stepper, 3 Line height and 3 Column width options.
 * Inside `FocusReader` its popover portals into the reader's popup layer,
 * keeping the app's theme and size, and Escape closes inner layers before
 * exiting Reading Mode.
 */
export function ReadingControl({
	settings,
	onChange,
	appMode,
	presets,
	onOpenChange,
	className,
	qaId = "reading",
}: ReadingControlProps) {
	const [open, setOpen] = useState(false);
	const innerEscapeRef = useRef<(() => boolean) | null>(null);
	const modalOpenRef = useRef(false);
	const container = useFocusPortalContainer();
	useFocusLayer(open);

	const effectiveBackground = resolveReadingBackground(settings, appMode);
	const canDecreaseSize = settings.textSizeStep > TEXT_SIZE_STEP_RANGE.min;
	const canIncreaseSize = settings.textSizeStep < TEXT_SIZE_STEP_RANGE.max;

	const changeOpen = (next: boolean) => {
		setOpen(next);
		onOpenChange?.(next);
	};

	return (
		<PopoverPrimitive.Root
			open={open}
			onOpenChange={(next, details) => {
				if (!next) {
					if (modalOpenRef.current) {
						details.cancel();
						return;
					}
					if (details.reason === "escape-key" && innerEscapeRef.current?.()) {
						details.cancel();
						return;
					}
				}
				changeOpen(next);
			}}
		>
			<PopoverPrimitive.Trigger
				aria-label="Reading settings"
				data-qa-id={`${qaId}-trigger`}
				className={cn(
					"bg-foreground text-background hover:opacity-90 focus-visible:ring-ring/50 inline-flex size-[30px] shrink-0 items-center justify-center rounded-full font-sans text-xs leading-none font-semibold tracking-tight shadow-sm transition-opacity outline-none select-none focus-visible:ring-3",
					className,
				)}
			>
				<span aria-hidden="true">Aa</span>
			</PopoverPrimitive.Trigger>
			<PopoverPrimitive.Portal container={container ?? undefined}>
				<PopoverPrimitive.Positioner
					side="bottom"
					align="end"
					sideOffset={8}
					className="isolate z-50"
				>
					<PopoverPrimitive.Popup
						aria-label="Reading settings"
						data-qa-id={`${qaId}-popover`}
						className={cn(
							// Opaque card without backdrop-filter on the popup itself: blurring directly
							// over FocusReader's scrolling column flickers on macOS Electron.
							"bg-popover text-popover-foreground inset-ring-foreground/10 flex w-[304px] origin-(--transform-origin) flex-col gap-0 rounded-[12px] p-0 text-[13px] shadow-md inset-ring outline-hidden",
							"data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
						)}
					>
						{presets ? (
							<ReadingPresetsHeader
								presets={presets}
								qaId={qaId}
								innerEscapeRef={innerEscapeRef}
								modalOpenRef={modalOpenRef}
							/>
						) : null}

						<div className="border-border-subtle border-b px-3.5 py-3">
							<div className="text-muted-foreground mb-2.5 text-xs">Background</div>
							<div role="radiogroup" aria-label="Background" className="grid grid-cols-3 gap-2">
								{READING_BACKGROUND_OPTIONS.map((option) => {
									const selected = effectiveBackground === option.value;
									return (
										<button
											key={option.value}
											type="button"
											role="radio"
											aria-checked={selected}
											aria-label={option.label}
											data-qa-id={`${qaId}-background-${option.value}`}
											onClick={() => onChange({ background: option.value }, "background")}
											className="focus-visible:ring-ring/50 flex flex-col items-center gap-1.5 rounded-lg outline-none focus-visible:ring-2"
										>
											<span
												className={cn(
													"flex h-10 w-full items-center justify-center rounded-lg border text-sm font-medium transition-colors",
													selected
														? "border-primary ring-primary/40 ring-1"
														: "border-border-subtle",
												)}
												style={{
													backgroundColor: option.previewBackground,
													color: option.previewForeground,
													...(settings.font === "serif" ? { fontFamily: READING_SERIF_FONT } : {}),
												}}
											>
												Aa
											</span>
											<span
												className={cn(
													"text-[11px]",
													selected ? "text-foreground font-medium" : "text-muted-foreground",
												)}
											>
												{option.label}
											</span>
										</button>
									);
								})}
							</div>
						</div>

						<div className="border-border-subtle flex min-h-8 items-center justify-between gap-3 border-b px-3.5 py-3">
							<span className="text-foreground text-xs">Dim other paragraphs</span>
							<Switch
								aria-label="Dim other paragraphs"
								data-qa-id={`${qaId}-dimming-switch`}
								checked={settings.dimOtherParagraphs}
								onCheckedChange={(checked) =>
									onChange({ dimOtherParagraphs: Boolean(checked) }, "dimming")
								}
							/>
						</div>

						<div className="flex flex-col gap-3 px-3.5 py-3">
							<Row label="Font">
								<Segmented label="Font" className="w-[156px]">
									<SegmentButton
										selected={settings.font === "sans"}
										label="Sans"
										qaId={`${qaId}-font-sans`}
										onSelect={() => onChange({ font: "sans" }, "font")}
									>
										Sans
									</SegmentButton>
									<SegmentButton
										selected={settings.font === "serif"}
										label="Serif"
										qaId={`${qaId}-font-serif`}
										onSelect={() => onChange({ font: "serif" }, "font")}
									>
										<span style={{ fontFamily: READING_SERIF_FONT }}>Serif</span>
									</SegmentButton>
								</Segmented>
							</Row>

							<Row label="Text size">
								<div className="border-border-subtle bg-muted/40 flex h-8 w-[156px] items-center rounded-lg border p-0.5">
									<button
										type="button"
										aria-label="Decrease text size"
										data-qa-id={`${qaId}-size-decrease`}
										disabled={!canDecreaseSize}
										onClick={() =>
											onChange({ textSizeStep: settings.textSizeStep - 1 }, "text-size")
										}
										className="text-foreground hover:bg-state-hover focus-visible:ring-ring/50 flex h-full w-11 items-center justify-center rounded-md text-xs font-semibold transition-colors outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-35"
									>
										A
									</button>
									<span aria-hidden="true" className="bg-border-subtle h-4 w-px shrink-0" />
									<span
										data-qa-id={`${qaId}-size`}
										className="text-foreground flex-1 text-center text-xs tabular-nums select-none"
									>
										{FOCUS_BASE_SIZE + settings.textSizeStep}px
									</span>
									<span aria-hidden="true" className="bg-border-subtle h-4 w-px shrink-0" />
									<button
										type="button"
										aria-label="Increase text size"
										data-qa-id={`${qaId}-size-increase`}
										disabled={!canIncreaseSize}
										onClick={() =>
											onChange({ textSizeStep: settings.textSizeStep + 1 }, "text-size")
										}
										className="text-foreground hover:bg-state-hover focus-visible:ring-ring/50 flex h-full w-11 items-center justify-center rounded-md text-sm font-semibold transition-colors outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-35"
									>
										A
									</button>
								</div>
							</Row>

							<Row label="Line height">
								<Segmented label="Line height" className="w-[156px]">
									{LINE_SPACINGS.map((step) => (
										<SegmentButton
											key={step}
											selected={settings.lineSpacing === step}
											label={LINE_SPACING_LABELS[step]}
											qaId={`${qaId}-spacing-${step}`}
											onSelect={() => onChange({ lineSpacing: step }, "line-spacing")}
										>
											<SpacingIcon step={step} />
										</SegmentButton>
									))}
								</Segmented>
							</Row>

							<Row label="Column width">
								<Segmented label="Column width" className="w-[156px]">
									{COLUMN_WIDTHS.map((step) => (
										<SegmentButton
											key={step}
											selected={settings.columnWidth === step}
											label={COLUMN_WIDTH_LABELS[step]}
											qaId={`${qaId}-width-${step}`}
											onSelect={() => onChange({ columnWidth: step }, "column-width")}
										>
											<WidthIcon step={step} />
										</SegmentButton>
									))}
								</Segmented>
							</Row>
						</div>
					</PopoverPrimitive.Popup>
				</PopoverPrimitive.Positioner>
			</PopoverPrimitive.Portal>
		</PopoverPrimitive.Root>
	);
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<div className="flex min-h-8 items-center justify-between gap-3">
			<span className="text-muted-foreground text-xs">{label}</span>
			{children}
		</div>
	);
}

function Segmented({
	label,
	qaId,
	className,
	children,
}: {
	readonly label: string;
	readonly qaId?: string;
	readonly className?: string;
	readonly children: ReactNode;
}) {
	return (
		<div
			role="radiogroup"
			aria-label={label}
			data-qa-id={qaId}
			className={cn(
				"border-border-subtle bg-muted/40 flex h-8 items-center rounded-lg border p-0.5",
				className,
			)}
		>
			{children}
		</div>
	);
}

function SegmentButton({
	selected,
	label,
	qaId,
	onSelect,
	children,
}: {
	readonly selected: boolean;
	readonly label: string;
	readonly qaId: string;
	readonly onSelect: () => void;
	readonly children: ReactNode;
}) {
	return (
		<button
			type="button"
			role="radio"
			aria-checked={selected}
			aria-label={label}
			data-qa-id={qaId}
			onClick={onSelect}
			className={cn(
				"focus-visible:ring-ring/50 flex h-full min-w-0 flex-1 items-center justify-center rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2",
				selected
					? "bg-accent text-accent-foreground shadow-xs"
					: "text-muted-foreground hover:text-foreground",
			)}
		>
			{children}
		</button>
	);
}
