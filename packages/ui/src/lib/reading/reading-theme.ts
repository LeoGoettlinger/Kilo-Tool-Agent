import type { CSSProperties } from "react";

import { getThemeVariant } from "../../themes/app-themes";
import type { ResolvedColorScheme } from "../../themes/theme-tokens";
import type { ReadingBackground, ReadingSettings } from "./settings";

/**
 * Roles globals.css derives from the palette at `:root`. A custom property's
 * `var()` resolves where it is declared, so a subtree with another palette
 * must restate them or it would inherit the app's computed values.
 */
const DERIVED_ROLES: Readonly<Record<string, string>> = {
	"--info-surface": "color-mix(in oklch, var(--info) 10%, transparent)",
	"--success-surface": "color-mix(in oklch, var(--success) 10%, transparent)",
	"--warning-surface": "color-mix(in oklch, var(--warning) 10%, transparent)",
	"--border-subtle": "color-mix(in oklch, var(--border) 60%, transparent)",
	"--state-hover": "color-mix(in oklch, var(--state-tint) 4%, transparent)",
	"--state-selected": "color-mix(in oklch, var(--state-tint) 7%, transparent)",
	"--state-selected-strong": "color-mix(in oklch, var(--state-tint) 10%, transparent)",
	"--ghost-hover": "var(--state-hover)",
	"--pane-hairline": "color-mix(in oklch, var(--foreground) 15%, transparent)",
	"--pane-surface": "var(--background)",
	"--pane-raised": "var(--card)",
	"--sidebar-accent": "var(--state-hover)",
};

const SEPIA_TOKEN_OVERRIDES: Readonly<Record<string, string>> = {
	background: "#f5eedc",
	foreground: "#2f271e",
	card: "#ebe2cc",
	"composer-draft": "#ebe2cc",
	"pane-raised-tint": "#ebe2cc",
	"card-foreground": "#2f271e",
	popover: "#f5eedc",
	"popover-foreground": "#2f271e",
	secondary: "#e6dcc4",
	"secondary-foreground": "#2f271e",
	muted: "#e6dcc4",
	"muted-foreground": "#6f6253",
	accent: "#e6dcc4",
	"accent-foreground": "#2f271e",
	border: "#dcd0b6",
	input: "#dcd0b6",
	"state-tint": "#2f271e",
	"app-scrollbar-thumb": "color-mix(in srgb, #6f6253 40%, transparent)",
	"app-scrollbar-thumb-hover": "color-mix(in srgb, #6f6253 60%, transparent)",
};

export interface ReadingBackgroundOption {
	readonly value: ReadingBackground;
	readonly label: string;
	readonly previewBackground: string;
	readonly previewForeground: string;
}

export const READING_BACKGROUND_OPTIONS: readonly ReadingBackgroundOption[] = [
	{
		value: "light",
		label: "Light",
		previewBackground: "#fafafa",
		previewForeground: "#18181b",
	},
	{
		value: "sepia",
		label: "Sepia",
		previewBackground: "#f5eedc",
		previewForeground: "#2f271e",
	},
	{
		value: "dark",
		label: "Dark",
		previewBackground: "#212228",
		previewForeground: "#e4e4e7",
	},
];

export interface ReadingThemeStyle {
	/** Spread on the subtree's root: tokens, derived roles and `color-scheme`. */
	readonly style: CSSProperties;
	/** Spread on the root too: scopes the `dark:` variant to the subtree's scheme. */
	readonly attributes: { readonly "data-theme": ResolvedColorScheme };
	/** Resolved scheme ("light" for Light & Sepia, "dark" for Dark). */
	readonly scheme: ResolvedColorScheme;
	/** The surface's code highlighting theme. */
	readonly shiki: string;
}

/** Effective Reading Mode background: explicit choice, or the app's current dark/light setting. */
export function resolveReadingBackground(
	settings: ReadingSettings,
	appMode: ResolvedColorScheme,
): ReadingBackground {
	return settings.background ?? appMode;
}

/**
 * Paints the Reading Mode take-over with Light, Sepia or Dark. Popovers and
 * menus opened inside portal into the popup layer and keep the app's theme.
 */
export function readingBackgroundStyle(background: ReadingBackground): ReadingThemeStyle {
	const scheme: ResolvedColorScheme = background === "dark" ? "dark" : "light";
	const variant = getThemeVariant("kilo", scheme);
	const rawTokens: Readonly<Record<string, string>> =
		background === "sepia" ? { ...variant.tokens, ...SEPIA_TOKEN_OVERRIDES } : variant.tokens;
	const tokens = Object.fromEntries(
		Object.entries(rawTokens).map(([key, value]) => [`--${key}`, value]),
	);
	const tint = "state-tint" in rawTokens ? {} : { "--state-tint": "var(--foreground)" };
	return {
		style: { ...tokens, ...tint, ...DERIVED_ROLES, colorScheme: scheme } as CSSProperties,
		attributes: { "data-theme": scheme },
		scheme,
		shiki: background === "sepia" ? "github-light" : variant.shiki,
	};
}
