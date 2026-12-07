import type { LocalModel, ModelDownload } from "../../contracts/index";

export type DownloadIdentity = Pick<ModelDownload, "source" | "modelId" | "quantizationId">;

/**
 * One catalog artifact's key. A download or identity without a source is the
 * first catalog's (calls naming no catalog use the first), so the first
 * catalog's key is the same with or without its source.
 */
export function catalogArtifactKey(identity: DownloadIdentity, firstSource?: string): string {
	const source = identity.source === firstSource ? "" : (identity.source ?? "");
	return `${source}\u0000${identity.modelId}\u0000${identity.quantizationId}`;
}

/**
 * The catalog an installed model came from. Models added before catalogs were
 * keyed carry no source: they came from the only catalog there was, the first.
 */
export function installedCatalogSource(
	model: LocalModel,
	firstSource: string | undefined,
): string | undefined {
	return model.catalog?.source ?? firstSource;
}

export function upsertDownload(
	downloads: readonly ModelDownload[] | undefined,
	download: ModelDownload,
	firstSource?: string,
): ModelDownload[] {
	const current = downloads ?? [];
	const key = catalogArtifactKey(download, firstSource);
	return [...current.filter((entry) => catalogArtifactKey(entry, firstSource) !== key), download];
}
