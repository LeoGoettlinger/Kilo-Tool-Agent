import { useQueryClient } from "@tanstack/react-query";
import { createElement, Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import type {
	ModelCatalogAccess,
	ModelCatalogSignInResult,
	ModelCatalogSummary,
} from "../../contracts/index";
import {
	localInferenceQueryKey,
	useLocalInference,
	useModelServerState,
	type LocalInferenceClient,
} from "../local-inference";

export type { ModelCatalogAccess, ModelCatalogSignInResult };

const NO_CATALOGS: readonly ModelCatalogSummary[] = [];
const selectCatalogs = (state: { catalogs?: readonly ModelCatalogSummary[] }) =>
	state.catalogs ?? NO_CATALOGS;
const sameCatalogs = (a: readonly ModelCatalogSummary[], b: readonly ModelCatalogSummary[]) =>
	JSON.stringify(a) === JSON.stringify(b);

/** Every `model-catalog` contribution `model-server` reports, highest priority first. */
export function useCatalogs(): readonly ModelCatalogSummary[] {
	return useModelServerState(selectCatalogs, sameCatalogs) ?? NO_CATALOGS;
}

/**
 * Refetches the catalogs whenever who one is read for changes (a sign-in,
 * sign-out, another account, or a catalog coming or going) — origin's
 * Anaconda account boundary, now over `model-server`'s `catalogs` state.
 */
export function CatalogAccessBoundary({ children }: { children: ReactNode }) {
	const catalogs = useCatalogs();
	const queryClient = useQueryClient();
	const previous = useRef(catalogs);

	useEffect(() => {
		if (sameCatalogs(previous.current, catalogs)) return;
		previous.current = catalogs;
		void queryClient.invalidateQueries({ queryKey: localInferenceQueryKey("listCatalog") });
	}, [catalogs, queryClient]);

	return createElement(Fragment, null, children);
}

export interface CatalogAccess {
	/** The catalog's contribution key; null without one. */
	source: string | null;
	/** False when no model catalog is contributed. */
	available: boolean;
	/** Whose catalog it is ("Anaconda"); null without one. */
	title: string | null;
	access: ModelCatalogAccess;
	resolving: boolean;
	signingIn: boolean;
	signIn(): Promise<ModelCatalogSignInResult>;
	cancelSignIn(): Promise<void>;
}

const UNAVAILABLE_ACCESS: ModelCatalogAccess = { status: "signed-out" };

/** The catalog `source` names, or the first; null without one. */
export function catalogSummaryFor(
	catalogs: readonly ModelCatalogSummary[],
	source: string | undefined,
): ModelCatalogSummary | null {
	return (
		(source === undefined ? undefined : catalogs.find((entry) => entry.source === source)) ??
		catalogs[0] ??
		null
	);
}

/**
 * A model catalog's access as the catalog UI needs it — the one `source`
 * names, or the first — tolerating no catalog. Mounting asks the catalog to
 * work out its access, as origin's catalog resolved the Anaconda session when
 * shown.
 */
export function useCatalogAccess(source?: string): CatalogAccess {
	const catalog = catalogSummaryFor(useCatalogs(), source);
	const client = useLocalInference();
	const [signingIn, setSigningIn] = useState(false);
	const available = catalog !== null;
	const catalogSource = catalog?.source;

	useEffect(() => {
		if (catalogSource === undefined) return;
		void client.resolveCatalogAccess({ source: catalogSource }).catch(() => undefined);
	}, [catalogSource, client]);

	const signIn = async (): Promise<ModelCatalogSignInResult> => {
		setSigningIn(true);
		const result = await signInToCatalog(client, catalogSource);
		setSigningIn(false);
		return result;
	};

	const cancelSignIn = async (): Promise<void> => {
		await client
			.cancelCatalogSignIn(catalogSource === undefined ? undefined : { source: catalogSource })
			.catch(() => undefined);
	};

	return {
		source: catalogSource ?? null,
		available,
		title: catalog?.title ?? null,
		access: catalog?.access ?? UNAVAILABLE_ACCESS,
		resolving: catalog?.access.status === "resolving",
		signingIn,
		signIn,
		cancelSignIn,
	};
}

async function signInToCatalog(
	client: LocalInferenceClient,
	source: string | undefined,
): Promise<ModelCatalogSignInResult> {
	try {
		return await client.signInToCatalog(source === undefined ? undefined : { source });
	} catch (cause) {
		return { ok: false, reason: cause instanceof Error ? cause.message : String(cause) };
	}
}

/**
 * Identifies whose account the catalog would be read for. Part of the catalog
 * query key, so signing in, out, or switching accounts never serves a catalog
 * cached under a different account (the query cache outlives the dialog).
 */
export function catalogAccountKey(catalog: Pick<CatalogAccess, "available" | "access">): string {
	if (!catalog.available) return "unavailable";
	const { access } = catalog;
	if (access.status !== "signed-in") return access.status;
	return `user:${access.accountKey}`;
}
