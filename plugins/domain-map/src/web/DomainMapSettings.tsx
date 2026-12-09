import { SettingsPageHeader } from "@kilo-desktop/ui/components/settings-page-header";
import { SummaryCard } from "@kilo-desktop/ui/components/summary-card";
import { Switch } from "@kilo-desktop/ui/components/switch";

import { domainMapVisibility, useDomainMapVisible } from "./visibility";

/** Settings → Developer → Domain Map: opts into showing the 3D Domain Map icon in the right sidebar. */
export function DomainMapSettings() {
	const visible = useDomainMapVisible();

	return (
		<div className="flex min-w-0 flex-col gap-6" data-qa-id="domain-map-settings">
			<SettingsPageHeader />
			<div className="bg-card min-w-0 overflow-hidden rounded-lg border">
				<SummaryCard.Row>
					<SummaryCard.Content>
						<SummaryCard.Title>
							<label htmlFor="domain-map-visible">Show 3D Domain Map in right sidebar</label>
						</SummaryCard.Title>
						<SummaryCard.Description className="line-clamp-none">
							Adds the Domain Map icon to the right sidebar rail so you can inspect live domain
							objects, subscriptions, and events in 3D.
						</SummaryCard.Description>
					</SummaryCard.Content>
					<SummaryCard.Actions>
						<Switch
							id="domain-map-visible"
							data-qa-id="domain-map-visible-toggle"
							checked={visible}
							onCheckedChange={(checked) => domainMapVisibility.set(checked)}
						/>
					</SummaryCard.Actions>
				</SummaryCard.Row>
			</div>
		</div>
	);
}
