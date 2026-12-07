import {
	definePlugin,
	environmentReady,
	KernelError,
	mainHost,
	type PluginEntry,
} from "@kilo-desktop/kernel";
import { KiloServer, McpServer } from "@kilo-desktop/plugin-core/contracts";
import { Workspaces } from "@kilo-desktop/plugin-work-sessions/contracts";

import { Marketplace } from "../contracts/index";
import { createMarketplaceApi, type MarketplaceDependencies } from "./marketplace";

export type MarketplaceMainOptions = Pick<MarketplaceDependencies, "which" | "platform">;

/**
 * kilo.marketplace in main: `kilo.marketplace/marketplace` over Kilo's
 * Marketplace API, reaching the server through `kilo.core/server`, the
 * workspaces through `kilo.work-sessions/workspaces`, and the MCP servers the
 * app adds to Kilo through `kilo.core/mcp-server` contributions (shown as
 * built in, not as user installs). kilo.core writes each one into Kilo's
 * `mcp` config under its bare contribution id.
 */
export function createMarketplaceMainEntry(options: MarketplaceMainOptions = {}): PluginEntry {
	return definePlugin({
		register(sdk) {
			sdk.domainObjects.provide(Marketplace, (ctx) => {
				const api = createMarketplaceApi({
					connect: async () => {
						const server = ctx.domainObjects.get(KiloServer);
						if (!server) throw new KernelError("UNAVAILABLE", "Kilo Server is unavailable.");
						return server.methods.connect(undefined);
					},
					workspaces: () => ctx.domainObjects.get(Workspaces)?.getState().workspaces ?? null,
					desktopMcps: async () =>
						ctx.extensions
							.list(McpServer)
							.filter((contribution) =>
								contribution.implementation
									? contribution.implementation.read() !== undefined
									: contribution.metadata.command !== undefined,
							)
							.map((contribution) => ({ id: contribution.id })),
					fetch: mainHost(ctx).net.fetch,
					logger: ctx.logger,
					...options,
				});
				return {
					initialState: {},
					methods: {
						...api,
						// Commands are found on PATH, so the check waits for the complete environment.
						checkCommands: async (input) => {
							await environmentReady(ctx);
							return api.checkCommands(input);
						},
					},
				};
			});
		},
	});
}
