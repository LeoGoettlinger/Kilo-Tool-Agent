import { queryOptions } from "@tanstack/react-query";

import type { ModelCatalogSummary } from "../../contracts/index";
import { localInferenceQueryKey, type LocalInferenceClient } from "../local-inference";
import { catalogAccountKey, type CatalogAccess } from "./use-catalog-access";

type CatalogRead = Pick<CatalogAccess, "source" | "available" | "access" | "resolving">;

/** A catalog summary as a catalog read needs it. */
export function catalogRead(summary: ModelCatalogSummary): CatalogRead {
	return {
		source: summary.source,
		available: true,
		access: summary.access,
		resolving: summary.access.status === "resolving",
	};
}

/**
 * A catalog read scoped to its catalog and the account it is read for, and
 * held until that account has resolved. Every catalog read goes through here
 * so the dialog and the settings page share one cache entry per catalog and
 * account.
 */
export function catalogListQueryOptions(client: LocalInferenceClient, access: CatalogRead) {
	const source = access.source ?? undefined;
	return queryOptions({
		queryKey: [...localInferenceQueryKey("listCatalog"), source ?? null, catalogAccountKey(access)],
		queryFn: () => client.listCatalog(source === undefined ? undefined : { source }),
		enabled: !access.resolving,
		retry: false,
		staleTime: 5 * 60 * 1_000,
	});
}
