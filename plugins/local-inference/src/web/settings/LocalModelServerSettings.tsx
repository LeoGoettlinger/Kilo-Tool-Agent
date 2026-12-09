import {
	ChevronDownIcon,
	CircleAlertIcon,
	FileUpIcon,
	LibraryIcon,
	ListFilterIcon,
	PlusIcon,
	RefreshCwIcon,
	SearchIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import { KernelClipboard, KernelOs } from "@kilo-desktop/kernel";
import { useDomainObject } from "@kilo-desktop/kernel/web";
import { SettingsPageHeader } from "@kilo-desktop/ui/components/settings-page-header";
import { Spinner } from "@kilo-desktop/ui/components/spinner";
import { Alert, AlertAction, AlertTitle } from "@kilo-desktop/ui/components/alert";
import { Button } from "@kilo-desktop/ui/components/button";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@kilo-desktop/ui/components/alert-dialog";
import { Dialog, DialogContent } from "@kilo-desktop/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@kilo-desktop/ui/components/dropdown-menu";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldLegend,
	FieldSet,
} from "@kilo-desktop/ui/components/field";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@kilo-desktop/ui/components/input-group";
import { ProviderIcon } from "@kilo-desktop/ui/components/provider-icon";
import { ScrollArea } from "@kilo-desktop/ui/components/scroll-area";
import { Separator } from "@kilo-desktop/ui/components/separator";
import { Skeleton } from "@kilo-desktop/ui/components/skeleton";
import { toast } from "@kilo-desktop/ui/components/sonner";
import { Switch } from "@kilo-desktop/ui/components/switch";
import { cn } from "@kilo-desktop/ui/lib/utils";

import {
	LOCAL_INFERENCE_TELEMETRY_EVENTS,
	MODEL_CATALOG_FLAG,
	type ModelDownload,
	type LocalModel,
	type LocalModelSettings,
	type ModelCatalogEntry,
} from "../../contracts/index";
import { ConnectionDetails } from "../connections/ConnectionDetails";
import {
	localInferenceQueryKey,
	localInferenceQueryOptions,
	useFlag,
	useFollowLocalInference,
	useLocalInference,
	useLocalInferenceMutation,
	useLocalInferenceQuery,
	usePathForFile,
	useTrack,
} from "../local-inference";
import { LocalModelCatalog } from "../catalog/ModelCatalog";
import { ModelCatalogDialogHeader } from "../catalog/ModelCatalogAccess";
import { ModelDetailPane, ModelDetailSkeleton } from "../catalog/ModelDetailPane";
import { catalogListQueryOptions, catalogRead } from "../catalog/catalog-query";
import {
	CatalogAccessBoundary,
	catalogSummaryFor,
	useCatalogAccess,
	useCatalogs,
} from "../catalog/use-catalog-access";
import { useModelInstallLink } from "../catalog/use-model-install-link";
import {
	catalogArtifactKey,
	installedCatalogSource,
	type DownloadIdentity,
	upsertDownload,
} from "../catalog/catalog-downloads";
import { ModelSettingsPanel } from "../models/ModelSettingsPanel";
import { ModelList } from "../models/ModelList";
import {
	ModelListSkeleton,
	NoMatchingModelsState,
	NoModelsEmptyState,
} from "../models/ModelManagementStates";
import {
	filterLocalModels,
	modelSourceFilters,
	type ModelSourceFilter,
} from "../models/model-filter";
import { formatFileSize, modelDisplayName } from "../models/model-format";
import { ServerSettings, ServerSettingsSkeleton } from "../server/ServerSettings";
import { SystemMonitor } from "../server/SystemMonitor";
import {
	presentServerStatus,
	type ServerStatusPresentation,
} from "../server/server-status-presentation";

const interactiveScrollbarClassName =
	"[&_[data-slot=scroll-area-scrollbar]]:opacity-0 hover:[&_[data-slot=scroll-area-scrollbar]]:opacity-100 focus-within:[&_[data-slot=scroll-area-scrollbar]]:opacity-100";

interface CatalogSelection {
	readonly model: ModelCatalogEntry;
	readonly quantizationId?: string | undefined;
	readonly selectionKey?: number | undefined;
}

/**
 * The Model Catalog stays hidden behind the `local-model-catalog` flag.
 * Off by default: no Catalog section in the Add model menu, catalog dialog
 * never opens, and model install deep links report unavailability via a toast.
 */
export function LocalModelServerSettings() {
	return (
		<CatalogAccessBoundary>
			<LocalModelServerSettingsContent />
		</CatalogAccessBoundary>
	);
}

function ServerStatusToggle({
	presentation,
	labelPending,
	disabled,
	onCheckedChange,
}: {
	presentation: ServerStatusPresentation;
	/** Swap the status label for a skeleton until the first status read lands. */
	labelPending: boolean;
	disabled: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex h-7 items-center gap-2">
			<span className="text-muted-foreground flex items-center gap-1.5 text-sm">
				<span className={cn("size-1.5 rounded-full", presentation.indicatorClass)} aria-hidden />
				{labelPending ? (
					<Skeleton className="h-3.5 w-14" data-qa-id="local-model-server-status-pending" />
				) : (
					presentation.label
				)}
			</span>
			<Switch
				id="local-model-server-toggle"
				aria-label="Model server"
				checked={presentation.checked}
				disabled={disabled}
				onCheckedChange={onCheckedChange}
				data-qa-id="local-model-server-toggle"
			/>
		</div>
	);
}

function ModelsHeading() {
	return (
		<FieldContent>
			<FieldLegend id="models-heading" variant="label" className="mb-0">
				Models
			</FieldLegend>
			<FieldDescription>Manage local models and configure how each one runs.</FieldDescription>
		</FieldContent>
	);
}

function RuntimeHeading() {
	return (
		<FieldContent>
			<FieldLegend id="runtime-heading" variant="label" className="mb-0">
				Runtime
			</FieldLegend>
			<FieldDescription>
				Configure how the server runs, loads models, and accepts connections.
			</FieldDescription>
		</FieldContent>
	);
}

function LocalModelServerSettingsContent() {
	const client = useLocalInference();
	const queryClient = useQueryClient();
	const os = useDomainObject(KernelOs);
	const clipboard = useDomainObject(KernelClipboard);
	const pathForFile = usePathForFile();
	const track = useTrack();
	const trackLocalInference = (
		event: keyof typeof LOCAL_INFERENCE_TELEMETRY_EVENTS,
		data: Record<string, unknown> = {},
	) => track(LOCAL_INFERENCE_TELEMETRY_EVENTS[event], data);
	const catalogEnabled = useFlag(MODEL_CATALOG_FLAG);
	const modelFileInput = useRef<HTMLInputElement>(null);
	const modelSaveQueue = useRef<Promise<void> | null>(null);
	const notifiedInstallRequestId = useRef<number | null>(null);
	const [catalogOpen, setCatalogOpen] = useState(false);
	const [catalogSelection, setCatalogSelection] = useState<CatalogSelection>();
	const [installRequest, dismissInstallRequest] = useModelInstallLink();
	const [openedInstallRequestId, setOpenedInstallRequestId] = useState<number>();
	const [appliedInstallRequestId, setAppliedInstallRequestId] = useState<number>();
	const [chosenCatalogSource, setChosenCatalogSource] = useState<string>();
	const catalogs = useCatalogs();
	const firstCatalogSource = catalogs[0]?.source;
	const catalogSource = catalogSummaryFor(catalogs, chosenCatalogSource)?.source;
	const [expandedModelIds, setExpandedModelIds] = useState<ReadonlySet<string>>(() => new Set());
	const [lastExpandedModelId, setLastExpandedModelId] = useState<string>();
	const [modelSearch, setModelSearch] = useState("");
	const [modelSourceFilter, setModelSourceFilter] = useState<ModelSourceFilter>("all");
	const [modelFileError, setModelFileError] = useState<string>();
	const [modelPendingDeletion, setModelPendingDeletion] = useState<LocalModel>();
	useFollowLocalInference();
	const models = useLocalInferenceQuery("listModels");
	const hasCatalogModels = Boolean(models.data?.some((model) => model.catalog));
	const installedCatalogSources = new Set(
		(models.data ?? []).flatMap((model) => {
			const source = model.catalog ? installedCatalogSource(model, firstCatalogSource) : undefined;
			return source === undefined ? [] : [source];
		}),
	);
	const status = useLocalInferenceQuery("status");
	const usage = useQuery({
		...localInferenceQueryOptions(client, "usage"),
		refetchInterval: 1_000,
		refetchIntervalInBackground: false,
	});
	const catalogHardware = useQuery({
		...localInferenceQueryOptions(client, "hardwareProfile"),
		enabled: catalogEnabled && catalogOpen,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const catalogAccount = useCatalogAccess(catalogSource);
	const catalogMetadata = useQuery({
		...catalogListQueryOptions(client, catalogAccount),
		// Flag-gated like catalogHardware: without it, a previously
		// catalog-imported model would still fetch metadata (and show a dead
		// "View in catalog" affordance) after a flag rollback.
		enabled:
			!catalogAccount.resolving &&
			catalogEnabled &&
			(catalogOpen ||
				(catalogAccount.source !== null && installedCatalogSources.has(catalogAccount.source))),
	});
	// Installed models from the other catalogs read their own catalog's metadata.
	const otherInstalledCatalogs = catalogEnabled
		? catalogs.filter(
				(catalog) =>
					catalog.source !== catalogAccount.source &&
					installedCatalogSources.has(catalog.source) &&
					catalog.access.status !== "resolving",
			)
		: [];
	const otherCatalogMetadata = useQueries({
		queries: otherInstalledCatalogs.map((catalog) =>
			catalogListQueryOptions(client, catalogRead(catalog)),
		),
	});
	const catalogDownloads = useLocalInferenceQuery("listDownloads");
	const start = useLocalInferenceMutation("connect", { invalidates: ["status"] });
	const stop = useLocalInferenceMutation("disconnect", { invalidates: ["status"] });
	const retry = useLocalInferenceMutation("retry", { invalidates: ["status"] });
	const serverSettings = useLocalInferenceQuery("settings");
	const updateServerSettings = useLocalInferenceMutation("updateSettings", {
		invalidates: ["settings", "status"],
	});
	const addModel = useLocalInferenceMutation("addModel", {
		invalidates: ["listModels", "status"],
	});
	const removeModel = useLocalInferenceMutation("removeModel", {
		invalidates: ["listModels", "status"],
	});
	const updateModel = useLocalInferenceMutation("updateModel", {
		invalidates: ["listModels", "status"],
	});

	function openCatalog(model?: ModelCatalogEntry, source?: string): void {
		if (!catalogEnabled) return;
		setChosenCatalogSource(source);
		dismissInstallRequest();
		setCatalogSelection(model ? { model } : undefined);
		setCatalogOpen(true);
	}

	function selectCatalogModel(model: ModelCatalogEntry): void {
		dismissInstallRequest();
		// Clicking the row that is already selected keeps the current selection: rebuilding it
		// would drop a deep link's quantization override and fall back to the recommendation.
		setCatalogSelection((current) => (current?.model.id === model.id ? current : { model }));
	}

	if (openedInstallRequestId !== installRequest?.id) {
		setOpenedInstallRequestId(installRequest?.id);
		if (installRequest) {
			// Install links name models in the first (default) catalog.
			setChosenCatalogSource(undefined);
			setCatalogOpen(true);
			if (!catalogMetadata.data || chosenCatalogSource !== undefined) {
				setCatalogSelection(undefined);
			}
		}
	}

	// Apply a model install link during render, in the same pass where
	// catalog metadata arrives: the details skeleton hands straight over to the
	// pane with no commit in between where the pane unmounts.
	if (appliedInstallRequestId !== installRequest?.id) {
		if (!installRequest) {
			setAppliedInstallRequestId(undefined);
		} else if (chosenCatalogSource === undefined && catalogMetadata.data) {
			setAppliedInstallRequestId(installRequest.id);
			const entry = catalogMetadata.data.models.find((model) => model.id === installRequest.model);
			if (entry) {
				const quantizationId =
					installRequest.file &&
					entry.quantizations.some((quantization) => quantization.id === installRequest.file)
						? installRequest.file
						: undefined;
				setCatalogSelection({ model: entry, quantizationId, selectionKey: installRequest.id });
			} else {
				setCatalogSelection(undefined);
			}
		}
	}

	useEffect(() => {
		if (!installRequest || appliedInstallRequestId !== installRequest.id) return;
		if (notifiedInstallRequestId.current === installRequest.id) return;
		const modelsList = catalogMetadata.data?.models;
		if (!modelsList) return;
		notifiedInstallRequestId.current = installRequest.id;
		const entry = modelsList.find((model) => model.id === installRequest.model);
		if (!entry) {
			toast.error("This model was not found in the catalog.");
		} else if (
			installRequest.file &&
			!entry.quantizations.some((quantization) => quantization.id === installRequest.file)
		) {
			toast.error("The selected model file is not available for local download.");
		}
		dismissInstallRequest();
	}, [installRequest, appliedInstallRequestId, catalogMetadata.data, dismissInstallRequest]);

	const serverStatus = status.data?.status;
	const pendingAction = start.isPending
		? ("starting" as const)
		: stop.isPending
			? ("stopping" as const)
			: retry.isPending
				? ("retrying" as const)
				: undefined;
	const statusPresentation = presentServerStatus(
		status.data,
		pendingAction,
		status.isPending,
		status.isError,
	);
	const transitionalStatus =
		serverStatus === "preparing-runtime" ||
		serverStatus === "starting" ||
		serverStatus === "stopping";
	const disabled =
		status.isPending || status.isError || pendingAction !== undefined || transitionalStatus;
	const statusError = status.data?.status === "error" ? status.data.message : status.error?.message;
	const connection = status.data?.status === "ready" ? status.data.connection : undefined;
	const modelRows = models.data ?? [];
	// Catalog-backed rows wait for catalog metadata (publisher icon,
	// quantization) so they render once, complete. The skeleton only covers the
	// first load: once rows have rendered, a later catalog refetch updates them
	// in place instead of flashing back to the skeleton.
	// catalogMetadata is flag-gated (idle queries report isPending=true forever),
	// so only count it when the flag is on; otherwise a catalog-imported model
	// with the flag off would hold the skeleton open and hide the local models.
	const installedMetadataPending =
		(catalogAccount.source !== null &&
			installedCatalogSources.has(catalogAccount.source) &&
			catalogMetadata.isPending) ||
		otherCatalogMetadata.some((query) => query.isPending);
	const modelManagementLoading =
		models.isPending || (catalogEnabled && hasCatalogModels && installedMetadataPending);
	const [modelListRendered, setModelListRendered] = useState(false);
	if (!modelManagementLoading && !modelListRendered) setModelListRendered(true);
	const modelManagementPending = modelManagementLoading && !modelListRendered;
	const visibleModelRows = filterLocalModels(modelRows, modelSearch, modelSourceFilter);
	const activeModelSourceFilter =
		modelSourceFilters.find((filter) => filter.value === modelSourceFilter) ??
		modelSourceFilters[0];
	const metadataBySource = new Map<string, readonly ModelCatalogEntry[]>();
	if (catalogAccount.source !== null && catalogMetadata.data) {
		metadataBySource.set(catalogAccount.source, catalogMetadata.data.models);
	}
	otherInstalledCatalogs.forEach((catalog, index) => {
		const data = otherCatalogMetadata[index]?.data;
		if (data) metadataBySource.set(catalog.source, data.models);
	});
	const catalogModels = new Map(
		modelRows.flatMap((model) => {
			const source = installedCatalogSource(model, firstCatalogSource);
			const entry =
				source === undefined
					? undefined
					: metadataBySource
							.get(source)
							?.find((candidate) => candidate.id === model.catalog?.modelId);
			return entry ? [[model.id, entry] as const] : [];
		}),
	);
	const catalogModel = catalogSelection?.model;
	const resolvingCatalogModelLink =
		installRequest !== null &&
		appliedInstallRequestId !== installRequest.id &&
		!catalogMetadata.isError &&
		(chosenCatalogSource !== undefined || catalogAccount.resolving || catalogMetadata.isPending);
	const catalogDetailOpen = catalogModel !== undefined || resolvingCatalogModelLink;
	const catalogDownloadRows = catalogDownloads.data ?? [];
	const addedCatalogArtifacts = new Map(
		modelRows.flatMap((model) => {
			if (!model.catalog) return [];
			const source = installedCatalogSource(model, firstCatalogSource);
			const identity = {
				...(source === undefined ? {} : { source }),
				modelId: model.catalog.modelId,
				quantizationId: model.catalog.quantizationId,
			};
			return [[catalogArtifactKey(identity, firstCatalogSource), model] as const];
		}),
	);
	const updateDownload = (download: ModelDownload) => {
		queryClient.setQueryData<ModelDownload[]>(localInferenceQueryKey("listDownloads"), (current) =>
			upsertDownload(current, download, firstCatalogSource),
		);
		return download;
	};
	const startCatalogDownload = (identity: DownloadIdentity) =>
		client.startDownload(identity).then(updateDownload);
	const cancelCatalogDownload = (identity: DownloadIdentity) =>
		client.cancelDownload(identity).then(updateDownload);
	const connectionModel =
		visibleModelRows.find((model) => model.id === lastExpandedModelId) ?? visibleModelRows[0];
	const setModelExpanded = (modelId: string, open: boolean) => {
		setExpandedModelIds((current) => {
			const next = new Set(current);
			if (open) next.add(modelId);
			else next.delete(modelId);
			return next;
		});
		if (open) setLastExpandedModelId(modelId);
	};
	const clearModelFilters = () => {
		setModelSearch("");
		setModelSourceFilter("all");
	};
	const loadedModelIds = new Set(
		status.data?.status === "ready" || status.data?.status === "loading-model"
			? status.data.loadedModelIds
			: [],
	);
	if (status.data?.status === "ready" && status.data.loadedModelId) {
		loadedModelIds.add(status.data.loadedModelId);
	}
	const copyConnectionDetail = (value: string) => {
		void clipboard?.methods.writeText({ text: value }).catch(() => undefined);
	};
	const requestModelDeletion = (model: LocalModel) => {
		removeModel.reset();
		setModelPendingDeletion(model);
	};
	const deleteModel = () => {
		if (!modelPendingDeletion) return;
		removeModel.mutate(
			{ id: modelPendingDeletion.id, mode: "delete-managed-file" },
			{ onSuccess: () => setModelPendingDeletion(undefined) },
		);
	};
	const importModel = (file: File | undefined) => {
		if (!file || addModel.isPending) return;
		if (!file.name.toLowerCase().endsWith(".gguf")) {
			setModelFileError("Only GGUF model files can be added.");
			return;
		}
		const path = pathForFile(file);
		if (!path) {
			setModelFileError("The selected file could not be resolved.");
			return;
		}
		setModelFileError(undefined);
		addModel.reset();
		addModel.mutate(
			{ path },
			{ onSuccess: () => trackLocalInference("modelInstalled", { source: "import" }) },
		);
	};
	const showCatalogMenu = catalogEnabled && catalogs.length > 0;
	const addModelError = modelFileError ?? addModel.error?.message;
	const saveModelSettings = (id: string, settings: LocalModelSettings) => {
		const save = (modelSaveQueue.current ?? Promise.resolve()).then(() =>
			updateModel.mutateAsync({ id, settings }).then(() => undefined),
		);
		modelSaveQueue.current = save.catch(() => undefined);
	};

	return (
		<div className="flex min-w-0 flex-col gap-6" data-qa-id="local-model-server-page">
			<SettingsPageHeader
				actions={
					<ServerStatusToggle
						presentation={statusPresentation}
						labelPending={status.isPending}
						disabled={disabled}
						onCheckedChange={(checked) => {
							if (checked) {
								start.mutate(undefined, {
									onSuccess: () => trackLocalInference("serverStarted"),
								});
							} else {
								stop.mutate(undefined, {
									onSuccess: () => trackLocalInference("serverStopped"),
								});
							}
						}}
					/>
				}
			/>
			<div className="flex min-w-0 flex-col gap-8">
				{statusError ? (
					<Alert variant="destructive" data-qa-id="local-model-server-error">
						<CircleAlertIcon aria-hidden="true" />
						<AlertTitle>{statusError}</AlertTitle>
						<AlertAction>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={retry.isPending || status.isFetching}
								data-qa-id="local-model-server-retry"
								onClick={() => {
									if (status.data?.status === "error") retry.mutate(undefined);
									else void status.refetch();
								}}
							>
								<RefreshCwIcon
									data-icon="inline-start"
									className={retry.isPending ? "animate-spin" : undefined}
								/>
								Try again
							</Button>
						</AlertAction>
					</Alert>
				) : null}
				<div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
					<SystemMonitor usage={usage.data} loading={usage.isPending} />
					<ConnectionDetails
						connection={connection}
						modelId={connectionModel?.id}
						onCopy={copyConnectionDetail}
					/>
				</div>
				<FieldSet className="mt-1 min-w-0" aria-labelledby="models-heading">
					<div className="flex items-center justify-between gap-4">
						<ModelsHeading />
						<input
							ref={modelFileInput}
							type="file"
							accept=".gguf"
							className="hidden"
							data-qa-id="local-model-server-file"
							onChange={(event) => {
								importModel(event.target.files?.[0]);
								event.target.value = "";
							}}
						/>
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button
										type="button"
										size="sm"
										disabled={addModel.isPending}
										data-qa-id="local-model-server-add-model"
									/>
								}
							>
								<PlusIcon data-icon="inline-start" aria-hidden="true" />
								Add model
								<ChevronDownIcon data-icon="inline-end" aria-hidden="true" />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								{showCatalogMenu ? (
									<>
										<DropdownMenuGroup>
											<DropdownMenuLabel>Catalog</DropdownMenuLabel>
											{catalogs.map((catalog) => (
												<DropdownMenuItem
													key={catalog.source}
													data-qa-id={`local-model-server-open-catalog-${catalog.source}`}
													onClick={() => {
														openCatalog(undefined, catalog.source);
													}}
												>
													<ProviderIcon
														provider={catalog.icon ?? catalog.title}
														variant="color"
														size={14}
														fallback={<LibraryIcon aria-hidden="true" />}
													/>
													{catalog.title}
												</DropdownMenuItem>
											))}
										</DropdownMenuGroup>
										<DropdownMenuSeparator />
									</>
								) : null}
								<DropdownMenuGroup>
									<DropdownMenuLabel>Import</DropdownMenuLabel>
									<DropdownMenuItem
										data-qa-id="local-model-server-import-gguf"
										onClick={() => {
											setModelFileError(undefined);
											addModel.reset();
											modelFileInput.current?.click();
										}}
									>
										<FileUpIcon aria-hidden="true" />
										Local GGUF
									</DropdownMenuItem>
								</DropdownMenuGroup>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
					{addModelError ? (
						<Field data-invalid>
							<FieldError>{addModelError}</FieldError>
						</Field>
					) : null}
					{modelManagementPending ? (
						<ModelListSkeleton />
					) : modelRows.length === 0 ? (
						<div className="border-border bg-card rounded-lg border">
							<NoModelsEmptyState failed={models.isError} catalogEnabled={showCatalogMenu} />
						</div>
					) : (
						<div className="flex min-w-0 flex-col gap-3">
							<div className="flex items-center gap-2" data-qa-id="local-model-list-controls">
								<InputGroup size="sm" className="min-w-0 flex-1">
									<InputGroupInput
										type="search"
										aria-label="Search models"
										placeholder="Search models"
										value={modelSearch}
										data-qa-id="local-model-search"
										onChange={(event) => setModelSearch(event.currentTarget.value)}
									/>
									<InputGroupAddon>
										<SearchIcon aria-hidden="true" />
									</InputGroupAddon>
								</InputGroup>
								<DropdownMenu>
									<DropdownMenuTrigger
										render={
											<Button
												type="button"
												variant={modelSourceFilter === "all" ? "outline" : "secondary"}
												size="icon-sm"
												aria-label={`Filter models: ${activeModelSourceFilter.label}`}
												className="shrink-0"
												data-qa-id="local-model-source-filter"
											/>
										}
									>
										<ListFilterIcon aria-hidden="true" />
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end">
										<DropdownMenuGroup>
											<DropdownMenuLabel>Model source</DropdownMenuLabel>
											<DropdownMenuRadioGroup value={modelSourceFilter}>
												{modelSourceFilters.map((filter) => (
													<DropdownMenuRadioItem
														key={filter.value}
														value={filter.value}
														closeOnClick
														onClick={() => setModelSourceFilter(filter.value)}
													>
														{filter.label}
													</DropdownMenuRadioItem>
												))}
											</DropdownMenuRadioGroup>
										</DropdownMenuGroup>
									</DropdownMenuContent>
								</DropdownMenu>
							</div>
							{visibleModelRows.length > 0 ? (
								<ModelList
									models={visibleModelRows}
									catalogModels={catalogModels}
									loadedModelIds={loadedModelIds}
									expandedModelIds={expandedModelIds}
									onExpandedChange={setModelExpanded}
									renderSettings={(model) => (
										<ModelSettingsPanel
											model={model}
											error={
												updateModel.variables?.id === model.id
													? updateModel.error?.message
													: undefined
											}
											onSave={(settings) => saveModelSettings(model.id, settings)}
										/>
									)}
									removing={removeModel.isPending}
									onRemove={(model) => removeModel.mutate({ id: model.id, mode: "registry-only" })}
									onReveal={(model) => {
										void os?.methods.showItemInFolder({ path: model.path }).catch(() => undefined);
									}}
									onDelete={requestModelDeletion}
									onOpenCatalog={(catalogEntry, model) => {
										openCatalog(catalogEntry, installedCatalogSource(model, firstCatalogSource));
									}}
								/>
							) : (
								<NoMatchingModelsState onClear={clearModelFilters} />
							)}
						</div>
					)}
				</FieldSet>
				<FieldSet className="min-w-0" aria-labelledby="runtime-heading">
					<RuntimeHeading />
					<div className="bg-card min-w-0 overflow-hidden rounded-lg border">
						{serverSettings.isPending ? (
							<ServerSettingsSkeleton />
						) : (
							<ServerSettings
								settings={serverSettings.data ?? {}}
								disabled={serverSettings.isError}
								error={updateServerSettings.error?.message}
								onSave={async (settings) => {
									await updateServerSettings.mutateAsync(settings);
								}}
							/>
						)}
					</div>
				</FieldSet>
			</div>
			<Dialog
				open={catalogOpen}
				onOpenChange={(open) => {
					setCatalogOpen(open);
					if (!open) {
						dismissInstallRequest();
						setCatalogSelection(undefined);
						setChosenCatalogSource(undefined);
					}
				}}
			>
				<DialogContent
					className="h-[min(48rem,calc(100dvh-4rem))] grid-rows-[minmax(0,1fr)] overflow-hidden sm:w-[calc(100%-4rem)] sm:max-w-6xl"
					data-qa-id="local-model-catalog-dialog"
				>
					<div
						className={cn(
							"-m-4 grid min-h-0",
							catalogDetailOpen
								? "grid-cols-[minmax(0,3fr)_auto_minmax(22rem,2fr)]"
								: "grid-cols-[minmax(0,1fr)]",
						)}
					>
						<div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
							<ModelCatalogDialogHeader source={catalogSource} />
							<ScrollArea
								className={cn(
									"min-h-0 min-w-0 [&_[data-slot=scroll-area-viewport]]:scroll-fade-y [&_[data-slot=scroll-area-viewport]]:overflow-x-hidden",
									// Let the catalog fill the pane so full-pane states (sign-in,
									// error, empty) can center vertically.
									"[&_[data-slot=scroll-area-viewport]>div]:flex [&_[data-slot=scroll-area-viewport]>div]:min-h-full [&_[data-slot=scroll-area-viewport]>div]:flex-col",
									interactiveScrollbarClassName,
								)}
								data-qa-id="model-catalog-pane"
							>
								<div className="flex w-full min-w-0 flex-1 flex-col overflow-x-hidden px-4 pr-3 pb-4">
									<LocalModelCatalog
										key={catalogSource ?? ""}
										source={catalogSource}
										onSelectModel={selectCatalogModel}
										selectedModelId={catalogModel?.id}
									/>
								</div>
							</ScrollArea>
						</div>
						{catalogDetailOpen ? (
							<>
								<Separator orientation="vertical" />
								<section className="bg-background/60 min-h-0 min-w-0" aria-label="Model details">
									{catalogModel ? (
										<ModelDetailPane
											source={catalogSource}
											model={catalogModel}
											initialQuantizationId={catalogSelection?.quantizationId}
											selectionKey={catalogSelection?.selectionKey}
											hardware={catalogHardware.data}
											downloads={catalogDownloadRows}
											addedCatalogArtifacts={addedCatalogArtifacts}
											onStartDownload={startCatalogDownload}
											onCancelDownload={cancelCatalogDownload}
											onDeleteModel={requestModelDeletion}
										/>
									) : (
										<ModelDetailSkeleton />
									)}
								</section>
							</>
						) : null}
					</div>
				</DialogContent>
			</Dialog>
			<AlertDialog
				open={modelPendingDeletion !== undefined}
				onOpenChange={(open) => {
					if (!open && !removeModel.isPending) setModelPendingDeletion(undefined);
				}}
			>
				<AlertDialogContent data-qa-id="local-model-delete-dialog">
					<AlertDialogHeader>
						<AlertDialogTitle>Delete downloaded model?</AlertDialogTitle>
						<AlertDialogDescription>
							This permanently deletes{" "}
							{modelPendingDeletion ? modelDisplayName(modelPendingDeletion) : "this model"}
							{modelPendingDeletion?.sizeBytes
								? ` (${formatFileSize(modelPendingDeletion.sizeBytes)})`
								: ""}{" "}
							from this computer. You can download it again later.
						</AlertDialogDescription>
						{removeModel.error ? <FieldError>{removeModel.error.message}</FieldError> : null}
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={removeModel.isPending}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							disabled={removeModel.isPending}
							data-qa-id="local-model-delete-confirm"
							onClick={deleteModel}
						>
							{removeModel.isPending ? (
								<Spinner data-icon="inline-start" aria-hidden="true" />
							) : null}
							{removeModel.isPending ? "Deleting…" : "Delete file"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
