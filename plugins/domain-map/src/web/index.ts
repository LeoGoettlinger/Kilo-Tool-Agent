import { OrbitIcon } from "lucide-react";

import { definePlugin } from "@kilo-desktop/kernel";
import { RightSidebarPanel, SettingsSection } from "@kilo-desktop/plugin-shell/contracts";

import { DomainMapSettings } from "./DomainMapSettings";
import { DomainMapPanel } from "./map/DomainMapPanel";
import { mapPreferences } from "./map/preferences";
import { DOMAIN_MAP_VISIBLE_STORAGE_KEY, domainMapVisibility } from "./visibility";

/**
 * kilo.domain-map's renderer entry: the Domain Map as a panel in the shell's
 * right sidebar (hidden until enabled in Settings → Developer → Domain Map),
 * behind the `developer` flag (its manifest `when`).
 */
export const domainMapWebEntry = definePlugin({
	register(sdk) {
		// The map's view preferences start fresh each time the plugin starts.
		mapPreferences.reset();
		const syncVisibility = () => sdk.context.set("visible", domainMapVisibility.current);
		domainMapVisibility.load();
		syncVisibility();
		sdk.onDispose(domainMapVisibility.subscribe(syncVisibility));
		if (typeof window !== "undefined") {
			const onStorage = (event: StorageEvent) => {
				if (event.key === null || event.key === DOMAIN_MAP_VISIBLE_STORAGE_KEY) {
					domainMapVisibility.load();
				}
			};
			window.addEventListener("storage", onStorage);
			sdk.onDispose(() => window.removeEventListener("storage", onStorage));
		}
		sdk.extensions.implement(RightSidebarPanel, "domain-map", {
			component: DomainMapPanel,
			icon: OrbitIcon,
		});
		sdk.extensions.implement(SettingsSection, "domain-map", {
			component: DomainMapSettings,
			icon: OrbitIcon,
		});
	},
});
