import type { ModelCatalogFile } from "../../contracts";

export interface CatalogDownloadArtifact {
	/** The `model-catalog` contribution key the artifact comes from. */
	readonly source?: string;
	readonly modelId: string;
	readonly quantizationId: string;
	readonly modelName: string;
	readonly publisher: string;
	readonly quantization: string;
	/** The main file's name, when the catalog names it (split models need it). */
	readonly fileName?: string;
	readonly sizeBytes: number;
	readonly sha256: string;
	/** Files downloaded with the main one (shards, draft, projector). */
	readonly files?: readonly ModelCatalogFile[];
}

export interface ModelDownloadIdentity {
	readonly source?: string | undefined;
	readonly modelId: string;
	readonly quantizationId: string;
}
