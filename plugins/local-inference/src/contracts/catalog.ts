import { z } from "zod";

export const modelCatalogCapabilitiesSchema = z.object({
	chat: z.boolean(),
	embedding: z.boolean(),
	vision: z.boolean(),
	toolCalling: z.boolean(),
});

export type ModelCatalogCapabilities = z.infer<typeof modelCatalogCapabilitiesSchema>;

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/i);

/** A GGUF file name kept as-is on disk (split shards must keep their `-0000N-of-0000M` names). */
const ggufFileNameSchema = z
	.string()
	.min(1)
	.max(255)
	.regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$/);

export const modelCatalogFileRoleSchema = z.enum(["shard", "draft", "mmproj"]);
export type ModelCatalogFileRole = z.infer<typeof modelCatalogFileRoleSchema>;

/**
 * A file a quantization needs besides its main GGUF: the remaining shards of
 * a split model, a speculative-decoding draft model, or a vision projector.
 * Downloaded and verified with the main file, into the same folder.
 */
export const modelCatalogFileSchema = z.object({
	role: modelCatalogFileRoleSchema,
	name: ggufFileNameSchema,
	sizeBytes: z.number().int().positive(),
	sha256: sha256Schema,
});
export type ModelCatalogFile = z.infer<typeof modelCatalogFileSchema>;

export const modelCatalogQuantizationSchema = z.object({
	id: z.string().min(1),
	method: z.string().min(1),
	sizeBytes: z.number().int().positive(),
	sha256: sha256Schema,
	/** The main file's name; required to keep a split model's first shard findable. */
	fileName: ggufFileNameSchema.optional(),
	files: z.array(modelCatalogFileSchema).optional(),
});

export type ModelCatalogQuantization = z.infer<typeof modelCatalogQuantizationSchema>;

export const modelCatalogEntrySchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	description: z.string(),
	numParameters: z.number().int().nonnegative(),
	activeParameters: z.number().int().nonnegative().optional(),
	activeParametersEstimated: z.boolean().optional(),
	modelType: z.string(),
	publisher: z.string(),
	libraryName: z.string(),
	license: z.string(),
	contextWindowSize: z.number().int().nonnegative(),
	publishedAt: z.string().nullable().optional(),
	tags: z.array(z.string()).default([]),
	quantizations: z.array(modelCatalogQuantizationSchema).default([]),
	capabilities: modelCatalogCapabilitiesSchema.default({
		chat: false,
		embedding: false,
		vision: false,
		toolCalling: false,
	}),
});

export type ModelCatalogEntry = z.infer<typeof modelCatalogEntrySchema>;

export const modelCatalogSchema = z.object({
	models: z.array(modelCatalogEntrySchema),
	total: z.number().int().nonnegative(),
});

export type ModelCatalog = z.infer<typeof modelCatalogSchema>;

export const modelDownloadStatusSchema = z.enum([
	"downloading",
	"cancelling",
	"completed",
	"failed",
	"cancelled",
]);

export const modelDownloadSchema = z.object({
	/** The `model-catalog` contribution key the model comes from; the first catalog when omitted. */
	source: z.string().min(1).optional(),
	modelId: z.string().min(1),
	quantizationId: z.string().min(1),
	status: modelDownloadStatusSchema,
	transferredBytes: z.number().int().nonnegative(),
	totalBytes: z.number().int().positive(),
	percentage: z.number().int().min(0).max(100),
	error: z.string().min(1).optional(),
});

export type ModelDownload = z.infer<typeof modelDownloadSchema>;

export const modelDownloadIdentitySchema = modelDownloadSchema.pick({
	source: true,
	modelId: true,
	quantizationId: true,
});

export type ModelDownloadIdentity = z.infer<typeof modelDownloadIdentitySchema>;

/** Every byte a quantization downloads: its main file and the files it needs. */
export function quantizationDownloadBytes(quantization: ModelCatalogQuantization): number {
	return (quantization.files ?? []).reduce(
		(total, file) => total + file.sizeBytes,
		quantization.sizeBytes,
	);
}
