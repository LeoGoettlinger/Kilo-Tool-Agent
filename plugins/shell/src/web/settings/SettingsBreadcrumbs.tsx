import { Fragment, useSyncExternalStore } from "react";
import { Link, useParams } from "@tanstack/react-router";

import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbSeparator,
} from "@kilo-desktop/ui/components/breadcrumb";
import type {
	SettingsCrumb,
	SettingsTrailStore,
} from "@kilo-desktop/ui/components/settings-page-header";

import { useSettingsSections } from "./sections";

type Crumb =
	| { readonly kind: "text"; readonly label: string }
	| { readonly kind: "section"; readonly label: string; readonly sectionId: string }
	| {
			readonly kind: "action";
			readonly label: string;
			readonly onSelect: () => void;
			readonly qaId?: string;
	  };

const CRUMB = "min-w-0 truncate";

function drilledCrumbs(crumbs: readonly SettingsCrumb[]): Crumb[] {
	return crumbs.map((crumb) =>
		crumb.onSelect
			? { kind: "action", label: crumb.label, onSelect: crumb.onSelect }
			: { kind: "text", label: crumb.label },
	);
}

/**
 * Settings, then the section and the steps it reports it has
 * drilled into (`useSettingsBreadcrumbs`), ending in the current page. The
 * last crumb is the page's title: `SettingsPageHeader` renders its title
 * there (`titleSlot`), falling back to the section's or step's name for a
 * page without one. The section's crumb goes back to its own page once the
 * section has drilled in.
 */
export function SettingsBreadcrumbs({
	trail: store,
	titleSlot,
}: {
	readonly trail: SettingsTrailStore;
	readonly titleSlot: (element: HTMLElement | null) => void;
}) {
	const trail = useSyncExternalStore(store.subscribe, store.get, store.get);
	const { section: sectionId } = useParams({ strict: false }) as { section?: string };
	const section = useSettingsSections().find((candidate) => candidate.id === sectionId);
	const drilled = section ? (trail?.crumbs ?? []) : [];

	const crumbs: Crumb[] = [{ kind: "text", label: "Settings" }];
	if (section) {
		if (drilled.length > 0) {
			crumbs.push(
				trail?.onSectionSelect
					? {
							kind: "action",
							label: section.metadata.title,
							onSelect: trail.onSectionSelect,
							qaId: "settings-breadcrumb-section",
						}
					: { kind: "section", label: section.metadata.title, sectionId: section.id },
			);
		}
		crumbs.push(...drilledCrumbs(drilled.slice(0, -1)));
	}
	const fallbackTitle = drilled.at(-1)?.label ?? section?.metadata.title;
	// Each crumb is keyed by the path to it, which names it uniquely in the trail.
	let path = "";
	const keyed = crumbs.map((crumb) => {
		path = `${path}/${crumb.label}`;
		return { key: path, crumb };
	});

	return (
		<Breadcrumb className="min-w-0" data-qa-id="settings-breadcrumbs">
			<BreadcrumbList className="flex-nowrap">
				{keyed.map(({ key, crumb }, index) => (
					<Fragment key={key}>
						{index > 0 ? <BreadcrumbSeparator /> : null}
						<BreadcrumbItem className="shrink-0">
							{crumb.kind === "section" ? (
								<BreadcrumbLink
									className={CRUMB}
									render={<Link to={`/settings/${crumb.sectionId}`} />}
									data-qa-id="settings-breadcrumb-section"
								>
									{crumb.label}
								</BreadcrumbLink>
							) : crumb.kind === "action" ? (
								<BreadcrumbLink
									className={CRUMB}
									render={<button type="button" onClick={crumb.onSelect} />}
									data-qa-id={crumb.qaId}
								>
									{crumb.label}
								</BreadcrumbLink>
							) : (
								<span className={CRUMB}>{crumb.label}</span>
							)}
						</BreadcrumbItem>
					</Fragment>
				))}
				<BreadcrumbSeparator />
				<BreadcrumbItem className="min-w-0">
					<span
						aria-current="page"
						className="text-foreground flex min-w-0 items-center font-medium"
						data-qa-id="settings-breadcrumb-current"
					>
						<span ref={titleSlot} className="peer flex min-w-0 items-center gap-2 empty:hidden" />
						<span className="hidden min-w-0 truncate peer-empty:block">{fallbackTitle}</span>
					</span>
				</BreadcrumbItem>
			</BreadcrumbList>
		</Breadcrumb>
	);
}
