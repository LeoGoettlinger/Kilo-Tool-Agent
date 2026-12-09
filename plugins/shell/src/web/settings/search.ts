import type { Contribution } from "@kilo-desktop/kernel";
import { useExtensions } from "@kilo-desktop/kernel/web";

import { Setting } from "../../contracts";
import type { SettingsSectionContribution } from "./sections";

export type SettingContribution = Contribution<typeof Setting>;

/** A setting with the visible section it lives on. */
export interface SearchableSetting {
	readonly setting: SettingContribution;
	readonly section: SettingsSectionContribution;
}

/** `section` as a contribution key: a bare id names one of the contributing plugin's own sections. */
export function settingSectionKey(setting: SettingContribution): string {
	const { section } = setting.metadata;
	return section.includes("/") ? section : `${setting.pluginId}/${section}`;
}

/** Visible settings on visible sections; a setting whose section isn't shown can't be reached. */
export function useSearchableSettings(
	sections: readonly SettingsSectionContribution[],
): readonly SearchableSetting[] {
	const settings = useExtensions(Setting);
	const byKey = new Map<string, SettingsSectionContribution>(
		sections.map((section) => [section.key, section]),
	);
	return settings.flatMap((setting) => {
		const section = byKey.get(settingSectionKey(setting));
		return section ? [{ setting, section }] : [];
	});
}

export function normalizeSearchText(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * Settings matching `query`: every word must appear in the setting's title,
 * its section's title or a keyword. Primary settings come before secondary
 * ones, then by how well the title matches (exact, prefix, substring, all
 * words, the whole phrase elsewhere), then in their original order.
 */
export function searchSettings(
	query: string,
	settings: readonly SearchableSetting[],
): SearchableSetting[] {
	const phrase = normalizeSearchText(query);
	if (phrase === "") return [];
	const words = phrase.split(" ");
	return settings
		.flatMap((entry, index) => {
			const title = normalizeSearchText(entry.setting.metadata.title);
			const fields = [
				title,
				normalizeSearchText(entry.section.metadata.title),
				...entry.setting.metadata.keywords.map(normalizeSearchText),
			];
			if (!words.every((word) => fields.some((field) => field.includes(word)))) return [];
			const rank =
				title === phrase
					? 5
					: title.startsWith(phrase)
						? 4
						: title.includes(phrase)
							? 3
							: words.every((word) => title.includes(word))
								? 2
								: fields.some((field) => field.includes(phrase))
									? 1
									: 0;
			return [{ entry, index, rank }];
		})
		.toSorted(
			(left, right) =>
				Number(left.entry.setting.metadata.secondary) -
					Number(right.entry.setting.metadata.secondary) ||
				right.rank - left.rank ||
				left.index - right.index,
		)
		.map(({ entry }) => entry);
}
