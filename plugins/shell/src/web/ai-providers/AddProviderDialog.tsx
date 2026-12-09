import { useVirtualizer } from "@tanstack/react-virtual";
import {
	ArrowRightIcon,
	ChevronRightIcon,
	CpuIcon,
	PlusIcon,
	SearchIcon,
	XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type {
	AiProvider,
	AiProviderOAuthAuthorization,
	CustomAiProvider,
} from "@kilo-desktop/plugin-core/contracts";

import { Button } from "@kilo-desktop/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@kilo-desktop/ui/components/dialog";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@kilo-desktop/ui/components/input-group";
import {
	Item,
	ItemActions,
	ItemContent,
	ItemGroup,
	ItemTitle,
} from "@kilo-desktop/ui/components/item";
import { ProviderIcon } from "@kilo-desktop/ui/components/provider-icon";
import { Separator } from "@kilo-desktop/ui/components/separator";
import { cn } from "@kilo-desktop/ui/lib/utils";

import { filterAiProviders } from "./ai-provider-rows";
import {
	CustomProviderForm,
	EMBEDDED_CUSTOM_PROVIDER_CONTENT_CLASS_NAME,
} from "./CustomProviderDialog";
import { ProviderConnectForm } from "./ProviderConnectDialog";

type ProviderChoice = { type: "catalog"; provider: AiProvider } | { type: "custom" };

export function AddProviderDialog({
	open,
	recommended,
	other,
	blockedIds,
	pending,
	connectError,
	saveError,
	onOpenChange,
	onResetConnect,
	onResetSave,
	onConnect,
	onAuthorizeOAuth,
	onCompleteOAuth,
	onCancelOAuth,
	onOpenExternal,
	onCopyText,
	onSaveCustom,
}: {
	open: boolean;
	recommended: readonly AiProvider[];
	other: readonly AiProvider[];
	blockedIds: readonly string[];
	pending: boolean;
	connectError: string | null;
	saveError: string | null;
	onOpenChange: (open: boolean) => void;
	onResetConnect: () => void;
	onResetSave: () => void;
	onConnect: (
		provider: AiProvider,
		apiKey: string,
		metadata?: Record<string, string>,
	) => Promise<void>;
	onAuthorizeOAuth: (
		provider: AiProvider,
		method: number,
		inputs?: Record<string, string>,
	) => Promise<AiProviderOAuthAuthorization>;
	onCompleteOAuth: (provider: AiProvider, method: number, code?: string) => Promise<void>;
	onCancelOAuth: (provider: AiProvider) => void;
	onOpenExternal: (url: string) => void;
	onCopyText: (text: string) => void;
	onSaveCustom: (input: CustomAiProvider) => Promise<void>;
}) {
	const [choice, setChoice] = useState<ProviderChoice | null>(null);
	const [search, setSearch] = useState("");
	const allCatalog = [...recommended, ...other];
	const skipChooseStep = allCatalog.length === 0;

	const changeOpen = (next: boolean) => {
		if (!next && pending) return;
		if (!next) {
			if (choice?.type === "catalog") onCancelOAuth(choice.provider);
			onResetConnect();
			onResetSave();
			setChoice(null);
			setSearch("");
		}
		onOpenChange(next);
	};

	const back = () => {
		if (choice?.type === "catalog") onCancelOAuth(choice.provider);
		onResetConnect();
		onResetSave();
		setChoice(null);
	};

	const openCustom = () => {
		onResetSave();
		setChoice({ type: "custom" });
	};

	const selectCatalog = (provider: AiProvider) => {
		onResetConnect();
		setChoice({ type: "catalog", provider });
	};

	const custom = choice?.type === "custom" || skipChooseStep;
	const dialogQaId = custom
		? "kilo-providers-custom-dialog"
		: choice?.type === "catalog"
			? "kilo-providers-connect-dialog"
			: "kilo-providers-add-dialog";

	const trimmedSearch = search.trim();
	const isSearching = trimmedSearch.length > 0;
	const listProviders = isSearching ? filterAiProviders(allCatalog, trimmedSearch) : other;
	const showList = isSearching || other.length > 0;

	return (
		<Dialog open={open} onOpenChange={changeOpen}>
			<DialogContent
				data-qa-id={dialogQaId}
				style={{ transition: "none" }}
				className={cn("sm:max-w-xl", custom && EMBEDDED_CUSTOM_PROVIDER_CONTENT_CLASS_NAME)}
			>
				{choice?.type === "catalog" ? (
					<ProviderConnectForm
						key={choice.provider.id}
						provider={choice.provider}
						pending={pending}
						error={connectError}
						onBack={back}
						onCancel={() => changeOpen(false)}
						onResetConnect={onResetConnect}
						onConnected={() => changeOpen(false)}
						onSubmitApiKey={(apiKey, metadata) => onConnect(choice.provider, apiKey, metadata)}
						onAuthorizeOAuth={(method, inputs) => onAuthorizeOAuth(choice.provider, method, inputs)}
						onCompleteOAuth={(method, code) => onCompleteOAuth(choice.provider, method, code)}
						onCancelOAuth={() => onCancelOAuth(choice.provider)}
						onOpenExternal={onOpenExternal}
						onCopyText={onCopyText}
					/>
				) : custom ? (
					<CustomProviderForm
						existing={null}
						blockedIds={blockedIds}
						pending={pending}
						error={saveError}
						{...(!skipChooseStep ? { onBack: back } : {})}
						onCancel={() => changeOpen(false)}
						onSubmit={onSaveCustom}
					/>
				) : (
					<>
						<DialogHeader>
							<DialogTitle>Add AI Provider</DialogTitle>
							<DialogDescription>
								Choose a provider to connect, or configure a custom endpoint.
							</DialogDescription>
						</DialogHeader>

						<div className="flex min-h-0 flex-col gap-3">
							{!isSearching && recommended.length > 0 ? (
								<div className="flex flex-col gap-2" data-qa-id="kilo-providers-add-recommended">
									<p className="text-muted-foreground text-xs font-medium">Recommended</p>
									<ItemGroup className="grid gap-2 sm:grid-cols-2">
										{recommended.map((provider) => (
											<RecommendedProviderItem
												key={provider.id}
												provider={provider}
												disabled={pending}
												onSelect={() => selectCatalog(provider)}
											/>
										))}
									</ItemGroup>
								</div>
							) : null}

							{!isSearching && recommended.length > 0 ? (
								<div className="flex items-center gap-3 pt-1">
									<Separator className="flex-1" />
									<span className="text-muted-foreground shrink-0 text-xs">
										{other.length > 0 ? "Or choose from all providers" : "Or add a custom provider"}
									</span>
									<Separator className="flex-1" />
								</div>
							) : null}

							<div className="flex items-center gap-2">
								<InputGroup className="flex-1">
									<InputGroupAddon>
										<SearchIcon aria-hidden="true" />
									</InputGroupAddon>
									<InputGroupInput
										value={search}
										placeholder="Search providers..."
										aria-label="Search providers"
										disabled={pending}
										data-qa-id="kilo-providers-add-search"
										onChange={(event) => setSearch(event.target.value)}
									/>
									{search ? (
										<InputGroupAddon align="inline-end">
											<InputGroupButton
												type="button"
												size="icon-xs"
												aria-label="Clear search"
												onClick={() => setSearch("")}
											>
												<XIcon />
											</InputGroupButton>
										</InputGroupAddon>
									) : null}
								</InputGroup>
								<Button
									type="button"
									variant="outline"
									disabled={pending}
									onClick={openCustom}
									data-qa-id="kilo-providers-add-custom"
								>
									<PlusIcon data-icon="inline-start" />
									Custom provider
								</Button>
							</div>

							{showList ? (
								listProviders.length > 0 ? (
									<VirtualizedProviderList
										providers={listProviders}
										isSearching={isSearching}
										searchKey={trimmedSearch}
										disabled={pending}
										onSelect={selectCatalog}
									/>
								) : (
									<div
										className="border-border flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center"
										data-qa-id="kilo-providers-add-empty"
									>
										<p className="text-muted-foreground text-sm">
											No providers match &ldquo;{trimmedSearch}&rdquo;.
										</p>
										<Button type="button" variant="outline" size="sm" onClick={openCustom}>
											<PlusIcon data-icon="inline-start" />
											Configure custom provider
										</Button>
									</div>
								)
							) : null}
						</div>

						<DialogFooter>
							<Button type="button" variant="outline" onClick={() => changeOpen(false)}>
								Cancel
							</Button>
						</DialogFooter>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}

function RecommendedProviderItem({
	provider,
	disabled,
	onSelect,
}: {
	readonly provider: AiProvider;
	readonly disabled: boolean;
	readonly onSelect: () => void;
}) {
	return (
		<Item
			render={<button type="button" disabled={disabled} />}
			variant="outline"
			size="xs"
			className="bg-card/60 hover:bg-muted/70 min-w-0 flex-nowrap text-left"
			onClick={onSelect}
			data-qa-id={`kilo-providers-add-${provider.id}`}
		>
			<ProviderIcon
				provider={provider.id}
				variant="color"
				size={16}
				fallbackLabel={provider.name}
				className="shrink-0"
			/>
			<ItemContent className="min-w-0">
				<ItemTitle className="truncate font-normal">{provider.name}</ItemTitle>
			</ItemContent>
			<ItemActions>
				<ArrowRightIcon className="text-muted-foreground size-3.5" />
			</ItemActions>
		</Item>
	);
}

const PROVIDER_ROW_HEIGHT_PX = 34;
const PROVIDER_LIST_OVERSCAN = 6;
const PROVIDER_GRID_COLUMNS = 2;

function VirtualizedProviderList({
	providers,
	isSearching,
	searchKey,
	disabled,
	onSelect,
}: {
	readonly providers: readonly AiProvider[];
	readonly isSearching: boolean;
	readonly searchKey: string;
	readonly disabled: boolean;
	readonly onSelect: (provider: AiProvider) => void;
}) {
	"use no memo"; // useVirtualizer mutates one instance in place; memoized readers would show stale rows.
	const scrollRef = useRef<HTMLDivElement>(null);
	const rowCount = Math.ceil(providers.length / PROVIDER_GRID_COLUMNS);

	// This component opts out of React Compiler with "use no memo" above.
	// react-doctor-disable-next-line react-hooks-js/incompatible-library
	const virtualizer = useVirtualizer({
		count: rowCount,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => PROVIDER_ROW_HEIGHT_PX,
		overscan: PROVIDER_LIST_OVERSCAN,
		getItemKey: (rowIndex) => providers[rowIndex * PROVIDER_GRID_COLUMNS]?.id ?? rowIndex,
	});

	useEffect(() => {
		if (scrollRef.current) scrollRef.current.scrollTop = 0;
	}, [searchKey]);

	return (
		<div
			ref={scrollRef}
			className={cn(
				"scroll-fade-y overflow-y-auto",
				isSearching ? "max-h-[min(22rem,48dvh)]" : "max-h-40",
			)}
			data-qa-id="kilo-providers-add-all"
		>
			<div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
				{virtualizer.getVirtualItems().map((virtualRow) => {
					const start = virtualRow.index * PROVIDER_GRID_COLUMNS;
					const left = providers[start];
					const right = providers[start + 1];
					if (!left) return null;
					return (
						<div
							key={virtualRow.key}
							data-index={virtualRow.index}
							ref={virtualizer.measureElement}
							className="absolute top-0 left-0 grid w-full grid-cols-1 gap-x-2 pb-0.5 sm:grid-cols-2"
							style={{ transform: `translateY(${virtualRow.start}px)` }}
						>
							<div className="min-w-0">
								<CatalogProviderRow
									provider={left}
									disabled={disabled}
									onSelect={() => onSelect(left)}
								/>
							</div>
							{right ? (
								<div className="min-w-0">
									<CatalogProviderRow
										provider={right}
										disabled={disabled}
										onSelect={() => onSelect(right)}
									/>
								</div>
							) : null}
						</div>
					);
				})}
			</div>
		</div>
	);
}

function CatalogProviderRow({
	provider,
	disabled,
	onSelect,
}: {
	readonly provider: AiProvider;
	readonly disabled: boolean;
	readonly onSelect: () => void;
}) {
	return (
		<button
			type="button"
			disabled={disabled}
			title={provider.description ?? provider.name}
			className="group hover:bg-muted/70 focus-visible:bg-muted/70 focus-visible:ring-ring/50 flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
			onClick={onSelect}
			data-qa-id={`kilo-providers-add-${provider.id}`}
		>
			<ProviderIcon
				provider={provider.id}
				variant="color"
				size={16}
				fallback={
					<CpuIcon className="text-muted-foreground/60 size-4 shrink-0" aria-hidden="true" />
				}
				className="shrink-0"
			/>
			<span className="text-foreground min-w-0 flex-1 truncate">{provider.name}</span>
			<ChevronRightIcon className="text-muted-foreground size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
		</button>
	);
}
