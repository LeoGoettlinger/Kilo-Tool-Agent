import {
	ArrowRightIcon,
	CheckIcon,
	CircleAlertIcon,
	CopyIcon,
	ExternalLinkIcon,
	GlobeIcon,
	KeyRoundIcon,
	RefreshCwIcon,
	TerminalIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";

import type {
	AiProvider,
	AiProviderAuthMethod,
	AiProviderAuthPrompt,
	AiProviderOAuthAuthorization,
} from "@kilo-desktop/plugin-core/contracts";
import { Alert, AlertAction, AlertTitle } from "@kilo-desktop/ui/components/alert";
import { Button } from "@kilo-desktop/ui/components/button";
import {
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@kilo-desktop/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@kilo-desktop/ui/components/field";
import { Input } from "@kilo-desktop/ui/components/input";
import {
	Item,
	ItemActions,
	ItemContent,
	ItemGroup,
	ItemMedia,
	ItemTitle,
} from "@kilo-desktop/ui/components/item";
import { ProviderIcon } from "@kilo-desktop/ui/components/provider-icon";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@kilo-desktop/ui/components/select";
import { Spinner } from "@kilo-desktop/ui/components/spinner";
import { Textarea } from "@kilo-desktop/ui/components/textarea";

import { ApiKeyField } from "./ApiKeyField";
import {
	extractConfirmationCode,
	initialPromptValues,
	isBedrockAccessKeysMethod,
	isLocalOptionalApiKeyProvider,
	isPromptOptional,
	isPromptVisible,
	isSecretPrompt,
	isVertexServiceAccountMethod,
	LOCAL_PROVIDER_API_KEY_PLACEHOLDER,
	parseVertexServiceAccount,
	promptLabel,
	promptPlaceholder,
	resolveProviderAuthMethods,
	selectOptionLabel,
} from "./provider-auth";

type ConnectView =
	| { readonly kind: "select-method" }
	| { readonly kind: "api"; readonly methodIndex: number }
	| { readonly kind: "oauth-prompts"; readonly methodIndex: number }
	| { readonly kind: "oauth-authorizing"; readonly methodIndex: number }
	| {
			readonly kind: "oauth-auto";
			readonly methodIndex: number;
			readonly authorization: AiProviderOAuthAuthorization;
			readonly inputs?: Record<string, string> | undefined;
			readonly failed?: string | undefined;
	  }
	| {
			readonly kind: "oauth-code";
			readonly methodIndex: number;
			readonly authorization: AiProviderOAuthAuthorization;
	  };

function initialViewFor(methods: readonly AiProviderAuthMethod[]): ConnectView {
	if (methods.length !== 1) return { kind: "select-method" };
	const only = methods[0];
	if (!only || only.type === "api") return { kind: "api", methodIndex: 0 };
	if (only.prompts && only.prompts.length > 0) return { kind: "oauth-prompts", methodIndex: 0 };
	return { kind: "oauth-authorizing", methodIndex: 0 };
}

function errorMessage(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

function methodIcon(method: AiProviderAuthMethod): ReactNode {
	if (method.type === "api") return <KeyRoundIcon className="size-4" />;
	if (/headless|cli|device|terminal/i.test(method.label))
		return <TerminalIcon className="size-4" />;
	return <GlobeIcon className="size-4" />;
}

export interface ProviderConnectFormProps {
	readonly provider: AiProvider;
	readonly pending: boolean;
	readonly error: string | null;
	readonly onBack: () => void;
	readonly onCancel: () => void;
	readonly onResetConnect: () => void;
	readonly onConnected: () => void;
	readonly onSubmitApiKey: (apiKey: string, metadata?: Record<string, string>) => Promise<void>;
	readonly onAuthorizeOAuth: (
		method: number,
		inputs?: Record<string, string>,
	) => Promise<AiProviderOAuthAuthorization>;
	readonly onCompleteOAuth: (method: number, code?: string) => Promise<void>;
	readonly onCancelOAuth: () => void;
	readonly onOpenExternal: (url: string) => void;
	readonly onCopyText: (text: string) => void;
}

export function ProviderConnectForm({
	provider,
	pending,
	error,
	onBack,
	onCancel,
	onResetConnect,
	onConnected,
	onSubmitApiKey,
	onAuthorizeOAuth,
	onCompleteOAuth,
	onCancelOAuth,
	onOpenExternal,
	onCopyText,
}: ProviderConnectFormProps) {
	const methods = resolveProviderAuthMethods(provider);
	const [view, setView] = useState<ConnectView>(() => initialViewFor(methods));
	const attemptCounter = useRef(0);
	const oauthActive = useRef(false);
	const autoStarted = useRef(false);

	const activeMethod = view.kind === "select-method" ? undefined : methods[view.methodIndex];
	const canReturnToMethods = methods.length > 1 && view.kind !== "select-method";

	const startOAuthAttempt = (methodIndex: number, inputs?: Record<string, string>) => {
		const attempt = attemptCounter.current + 1;
		attemptCounter.current = attempt;
		oauthActive.current = true;
		onAuthorizeOAuth(methodIndex, inputs).then(
			(authorization) => {
				if (attemptCounter.current !== attempt) return;
				if (authorization.url) onOpenExternal(authorization.url);
				if (authorization.method === "code") {
					oauthActive.current = false;
					setView({ kind: "oauth-code", methodIndex, authorization });
					return;
				}
				setView({ kind: "oauth-auto", methodIndex, authorization, inputs });
				onCompleteOAuth(methodIndex).then(
					() => {
						if (attemptCounter.current !== attempt) return;
						oauthActive.current = false;
						onConnected();
					},
					(reason: unknown) => {
						if (attemptCounter.current !== attempt) return;
						oauthActive.current = false;
						setView((current) =>
							current.kind === "oauth-auto"
								? { ...current, failed: errorMessage(reason) }
								: current,
						);
					},
				);
			},
			(reason: unknown) => {
				if (attemptCounter.current !== attempt) return;
				oauthActive.current = false;
				setView({
					kind: "oauth-auto",
					methodIndex,
					authorization: { url: "", method: "auto", instructions: "" },
					inputs,
					failed: errorMessage(reason),
				});
			},
		);
	};

	const runOAuth = (methodIndex: number, inputs?: Record<string, string>) => {
		setView({ kind: "oauth-authorizing", methodIndex });
		startOAuthAttempt(methodIndex, inputs);
	};

	const startInitialOAuth = useEffectEvent(() => startOAuthAttempt(0));
	const cancelOnUnmount = useEffectEvent(() => {
		attemptCounter.current += 1;
		autoStarted.current = false;
		if (oauthActive.current) {
			oauthActive.current = false;
			onCancelOAuth();
		}
	});
	useEffect(() => {
		if (!autoStarted.current) {
			const only = methods.length === 1 ? methods[0] : undefined;
			if (only?.type === "oauth" && !(only.prompts && only.prompts.length > 0)) {
				autoStarted.current = true;
				startInitialOAuth();
			}
		}
		return () => {
			cancelOnUnmount();
		};
	}, [methods]);

	const handleBack = () => {
		attemptCounter.current += 1;
		if (oauthActive.current) {
			oauthActive.current = false;
			onCancelOAuth();
		}
		onResetConnect();
		if (canReturnToMethods) {
			setView({ kind: "select-method" });
			return;
		}
		onBack();
	};

	const handleCancel = () => {
		attemptCounter.current += 1;
		if (oauthActive.current) {
			oauthActive.current = false;
			onCancelOAuth();
		}
		onResetConnect();
		onCancel();
	};

	const selectMethod = (index: number) => {
		const chosen = methods[index];
		if (!chosen) return;
		onResetConnect();
		if (chosen.type === "api") {
			setView({ kind: "api", methodIndex: index });
			return;
		}
		if (chosen.prompts && chosen.prompts.length > 0) {
			setView({ kind: "oauth-prompts", methodIndex: index });
			return;
		}
		runOAuth(index);
	};

	const description = (() => {
		switch (view.kind) {
			case "select-method":
				return `Select a login method for ${provider.name}.`;
			case "api":
				if (isBedrockAccessKeysMethod(provider.id, activeMethod)) {
					return "Enter the AWS credentials Kilo should use to access Amazon Bedrock.";
				}
				if (isVertexServiceAccountMethod(provider.id, activeMethod)) {
					return "Paste your Google Cloud service-account JSON credentials.";
				}
				if (isLocalOptionalApiKeyProvider(provider.id)) {
					return `Connect to your local ${provider.name} server. Leave the API key empty if none is configured.`;
				}
				return `Enter your ${provider.name} API key to use its models.`;
			case "oauth-prompts":
				return `Enter the details needed to sign in with ${provider.name}.`;
			case "oauth-authorizing":
			case "oauth-auto":
				return `Complete sign-in for ${provider.name} to connect your account.`;
			case "oauth-code":
				return `Authorize in your browser and paste the authorization code for ${provider.name}.`;
		}
	})();

	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2">
					<ProviderIcon
						provider={provider.id}
						variant="color"
						size={18}
						fallbackLabel={provider.name}
					/>
					Add {provider.name}
				</DialogTitle>
				<DialogDescription>{description}</DialogDescription>
			</DialogHeader>

			{view.kind === "select-method" ? (
				<MethodSelectView
					methods={methods}
					disabled={pending}
					onSelect={selectMethod}
					onBack={handleBack}
					onCancel={handleCancel}
				/>
			) : view.kind === "api" && activeMethod ? (
				<ApiKeyConnectView
					key={`api-${view.methodIndex}`}
					provider={provider}
					method={activeMethod}
					pending={pending}
					serverError={error}
					onBack={handleBack}
					onSubmit={onSubmitApiKey}
				/>
			) : view.kind === "oauth-prompts" && activeMethod ? (
				<OAuthPromptsView
					key={`prompts-${view.methodIndex}`}
					provider={provider}
					method={activeMethod}
					onBack={handleBack}
					onContinue={(inputs) => runOAuth(view.methodIndex, inputs)}
				/>
			) : view.kind === "oauth-authorizing" ? (
				<OAuthAuthorizingView onBack={handleBack} onCancel={handleCancel} />
			) : view.kind === "oauth-auto" ? (
				<OAuthAutoView
					authorization={view.authorization}
					failed={view.failed}
					onRetry={() => runOAuth(view.methodIndex, view.inputs)}
					onOpenExternal={onOpenExternal}
					onCopyText={onCopyText}
					onBack={handleBack}
					onCancel={handleCancel}
				/>
			) : view.kind === "oauth-code" ? (
				<OAuthCodeView
					key={`code-${view.methodIndex}`}
					methodLabel={activeMethod?.label ?? provider.name}
					authorization={view.authorization}
					onOpenExternal={onOpenExternal}
					onSubmit={(code) => onCompleteOAuth(view.methodIndex, code)}
					onConnected={onConnected}
					onBack={handleBack}
				/>
			) : null}
		</>
	);
}

function MethodSelectView({
	methods,
	disabled,
	onSelect,
	onBack,
	onCancel,
}: {
	readonly methods: readonly AiProviderAuthMethod[];
	readonly disabled: boolean;
	readonly onSelect: (index: number) => void;
	readonly onBack: () => void;
	readonly onCancel: () => void;
}) {
	return (
		<>
			<ItemGroup className="flex flex-col gap-1.5" data-qa-id="kilo-providers-auth-methods">
				{methods.map((method, index) => (
					<Item
						key={`${method.type}:${method.label}`}
						render={<button type="button" disabled={disabled} />}
						variant="outline"
						size="xs"
						className="bg-card/60 hover:bg-muted/70 min-w-0 flex-nowrap text-left"
						onClick={() => onSelect(index)}
						data-qa-id={`kilo-providers-auth-method-${index}`}
					>
						<ItemMedia className="text-muted-foreground size-5 shrink-0">
							{methodIcon(method)}
						</ItemMedia>
						<ItemContent>
							<ItemTitle className="font-normal">{method.label || "API key"}</ItemTitle>
						</ItemContent>
						<ItemActions>
							<ArrowRightIcon className="text-muted-foreground size-3.5" />
						</ItemActions>
					</Item>
				))}
			</ItemGroup>

			<DialogFooter>
				<Button type="button" variant="outline" disabled={disabled} onClick={onBack}>
					Back
				</Button>
				<Button type="button" variant="ghost" disabled={disabled} onClick={onCancel}>
					Cancel
				</Button>
			</DialogFooter>
		</>
	);
}

function PromptFields({
	providerId,
	method,
	prompts,
	values,
	disabled,
	invalidKey,
	error,
	onChange,
}: {
	readonly providerId: string;
	readonly method: AiProviderAuthMethod;
	readonly prompts: readonly AiProviderAuthPrompt[];
	readonly values: Readonly<Record<string, string>>;
	readonly disabled: boolean;
	readonly invalidKey: string | null;
	readonly error: string | null;
	readonly onChange: (key: string, value: string) => void;
}) {
	const idPrefix = useId();
	return (
		<>
			{prompts.map((prompt) => {
				const fieldId = `${idPrefix}-${prompt.key}`;
				const label = promptLabel(providerId, prompt);
				const invalid = invalidKey === prompt.key;
				const value = values[prompt.key] ?? "";

				if (prompt.type === "select") {
					const currentOption = prompt.options.find((option) => option.value === value);
					return (
						<Field key={prompt.key} data-invalid={invalid || undefined}>
							<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
							<Select
								value={value}
								onValueChange={(next) => {
									if (typeof next === "string") onChange(prompt.key, next);
								}}
								disabled={disabled}
							>
								<SelectTrigger
									id={fieldId}
									className="w-full"
									aria-invalid={invalid}
									data-qa-id={`kilo-providers-prompt-${prompt.key}`}
								>
									<SelectValue placeholder="Select an option">
										{currentOption
											? selectOptionLabel(providerId, prompt.key, currentOption)
											: undefined}
									</SelectValue>
								</SelectTrigger>
								<SelectContent>
									{prompt.options.map((option) => (
										<SelectItem key={option.value} value={option.value}>
											{selectOptionLabel(providerId, prompt.key, option)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{invalid && error ? <FieldError>{error}</FieldError> : null}
						</Field>
					);
				}

				const placeholder = promptPlaceholder(providerId, prompt);
				return (
					<Field key={prompt.key} data-invalid={invalid || undefined}>
						<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
						{isSecretPrompt(providerId, method, prompt) ? (
							<ApiKeyField
								id={fieldId}
								value={value}
								placeholder={placeholder}
								disabled={disabled}
								invalid={invalid}
								qaId={`kilo-providers-prompt-${prompt.key}`}
								onChange={(next) => onChange(prompt.key, next)}
							/>
						) : (
							<Input
								id={fieldId}
								value={value}
								placeholder={placeholder}
								autoComplete="off"
								spellCheck={false}
								disabled={disabled}
								aria-invalid={invalid}
								data-qa-id={`kilo-providers-prompt-${prompt.key}`}
								onChange={(event) => onChange(prompt.key, event.target.value)}
							/>
						)}
						{invalid && error ? <FieldError>{error}</FieldError> : null}
					</Field>
				);
			})}
		</>
	);
}

function ApiKeyConnectView({
	provider,
	method,
	pending,
	serverError,
	onBack,
	onSubmit,
}: {
	readonly provider: AiProvider;
	readonly method: AiProviderAuthMethod;
	readonly pending: boolean;
	readonly serverError: string | null;
	readonly onBack: () => void;
	readonly onSubmit: (apiKey: string, metadata?: Record<string, string>) => Promise<void>;
}) {
	const keyId = useId();
	const [apiKey, setApiKey] = useState("");
	const [fields, setFields] = useState<Record<string, string>>(() =>
		initialPromptValues(method.prompts),
	);
	const [validationError, setValidationError] = useState<{
		readonly key: string;
		readonly message: string;
	} | null>(null);

	const bedrockKeys = isBedrockAccessKeysMethod(provider.id, method);
	const vertexCredentials = isVertexServiceAccountMethod(provider.id, method);
	const apiKeyOptional = isLocalOptionalApiKeyProvider(provider.id);
	const visiblePrompts = (method.prompts ?? []).filter((prompt) => isPromptVisible(prompt, fields));

	const primaryLabel = bedrockKeys
		? "AWS access key ID"
		: vertexCredentials
			? "Service-account JSON"
			: apiKeyOptional
				? `${provider.name} API key (optional)`
				: "API key";
	const primaryPlaceholder = bedrockKeys
		? "AKIA..."
		: vertexCredentials
			? "Paste the complete JSON credentials"
			: apiKeyOptional
				? "Leave empty for local server"
				: "sk-...";
	const primaryRequired = bedrockKeys
		? "AWS access key ID is required"
		: vertexCredentials
			? "Service-account JSON is required"
			: "API key is required";

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const trimmed = apiKey.trim();
		const resolvedKey = trimmed || (apiKeyOptional ? LOCAL_PROVIDER_API_KEY_PLACEHOLDER : "");
		if (!resolvedKey) {
			setValidationError({ key: "apiKey", message: primaryRequired });
			return;
		}
		const serviceAccount = vertexCredentials ? parseVertexServiceAccount(resolvedKey) : undefined;
		if (vertexCredentials && !serviceAccount) {
			setValidationError({
				key: "apiKey",
				message: "Enter valid service-account JSON credentials",
			});
			return;
		}
		const metadata: Record<string, string> = {};
		for (const prompt of visiblePrompts) {
			const value = (fields[prompt.key] ?? "").trim();
			if (!value && !isPromptOptional(provider.id, method, prompt)) {
				setValidationError({
					key: prompt.key,
					message: `${promptLabel(provider.id, prompt)} is required`,
				});
				return;
			}
			if (value) metadata[prompt.key] = value;
		}
		if (vertexCredentials && !metadata.project && !serviceAccount?.projectId) {
			setValidationError({
				key: "project",
				message: "The credentials must include project_id or a project ID override",
			});
			return;
		}
		if (bedrockKeys) metadata.authType = "accessKey";
		if (vertexCredentials) metadata.authType = "serviceAccount";
		setValidationError(null);
		void onSubmit(resolvedKey, Object.keys(metadata).length > 0 ? metadata : undefined);
	};

	const primaryInvalid = validationError?.key === "apiKey";
	const shownServerError = validationError === null ? serverError : null;

	return (
		<form
			onSubmit={handleSubmit}
			className="flex flex-col gap-4"
			data-qa-id="kilo-providers-api-form"
		>
			<Field data-invalid={primaryInvalid || Boolean(shownServerError) || undefined}>
				<FieldLabel htmlFor={keyId}>{primaryLabel}</FieldLabel>
				{vertexCredentials ? (
					<Textarea
						id={keyId}
						value={apiKey}
						placeholder={primaryPlaceholder}
						autoComplete="off"
						spellCheck={false}
						autoFocus
						disabled={pending}
						aria-invalid={primaryInvalid || Boolean(shownServerError)}
						className="max-h-48 font-mono text-xs"
						data-qa-id="kilo-providers-api-key"
						onChange={(event) => {
							setApiKey(event.target.value);
							if (validationError?.key === "apiKey") setValidationError(null);
						}}
					/>
				) : bedrockKeys ? (
					<Input
						id={keyId}
						value={apiKey}
						placeholder={primaryPlaceholder}
						autoComplete="off"
						spellCheck={false}
						autoFocus
						disabled={pending}
						aria-invalid={primaryInvalid || Boolean(shownServerError)}
						data-qa-id="kilo-providers-api-key"
						onChange={(event) => {
							setApiKey(event.target.value);
							if (validationError?.key === "apiKey") setValidationError(null);
						}}
					/>
				) : (
					<ApiKeyField
						id={keyId}
						value={apiKey}
						placeholder={primaryPlaceholder}
						autoFocus
						disabled={pending}
						invalid={primaryInvalid || Boolean(shownServerError)}
						qaId="kilo-providers-api-key"
						onChange={(next) => {
							setApiKey(next);
							if (validationError?.key === "apiKey") setValidationError(null);
						}}
					/>
				)}
				{primaryInvalid ? <FieldError>{validationError.message}</FieldError> : null}
			</Field>

			{visiblePrompts.length > 0 ? (
				<PromptFields
					providerId={provider.id}
					method={method}
					prompts={visiblePrompts}
					values={fields}
					disabled={pending}
					invalidKey={validationError?.key ?? null}
					error={validationError?.message ?? null}
					onChange={(key, value) => {
						setFields((current) => ({ ...current, [key]: value }));
						if (validationError?.key === key) setValidationError(null);
					}}
				/>
			) : null}

			{shownServerError ? <FieldError>{shownServerError}</FieldError> : null}

			<DialogFooter>
				<Button type="button" variant="outline" disabled={pending} onClick={onBack}>
					Back
				</Button>
				<Button type="submit" disabled={pending} data-qa-id="kilo-providers-connect">
					{pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
					{pending ? "Connecting…" : "Connect"}
				</Button>
			</DialogFooter>
		</form>
	);
}

function OAuthPromptsView({
	provider,
	method,
	onBack,
	onContinue,
}: {
	readonly provider: AiProvider;
	readonly method: AiProviderAuthMethod;
	readonly onBack: () => void;
	readonly onContinue: (inputs?: Record<string, string>) => void;
}) {
	const [fields, setFields] = useState<Record<string, string>>(() =>
		initialPromptValues(method.prompts),
	);
	const [validationError, setValidationError] = useState<{
		readonly key: string;
		readonly message: string;
	} | null>(null);

	const visiblePrompts = (method.prompts ?? []).filter((prompt) => isPromptVisible(prompt, fields));

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const inputs: Record<string, string> = {};
		for (const prompt of visiblePrompts) {
			const value = (fields[prompt.key] ?? "").trim();
			if (!value && !isPromptOptional(provider.id, method, prompt)) {
				setValidationError({
					key: prompt.key,
					message: `${promptLabel(provider.id, prompt)} is required`,
				});
				return;
			}
			if (value) inputs[prompt.key] = value;
		}
		setValidationError(null);
		onContinue(Object.keys(inputs).length > 0 ? inputs : undefined);
	};

	return (
		<form
			onSubmit={handleSubmit}
			className="flex flex-col gap-4"
			data-qa-id="kilo-providers-oauth-prompts"
		>
			<PromptFields
				providerId={provider.id}
				method={method}
				prompts={visiblePrompts}
				values={fields}
				disabled={false}
				invalidKey={validationError?.key ?? null}
				error={validationError?.message ?? null}
				onChange={(key, value) => {
					setFields((current) => ({ ...current, [key]: value }));
					if (validationError?.key === key) setValidationError(null);
				}}
			/>

			<DialogFooter>
				<Button type="button" variant="outline" onClick={onBack}>
					Back
				</Button>
				<Button type="submit" data-qa-id="kilo-providers-oauth-continue">
					Continue
				</Button>
			</DialogFooter>
		</form>
	);
}

function OAuthAuthorizingView({
	onBack,
	onCancel,
}: {
	readonly onBack: () => void;
	readonly onCancel: () => void;
}) {
	return (
		<>
			<div
				className="text-muted-foreground flex items-center gap-2 py-6 text-sm"
				role="status"
				data-qa-id="kilo-providers-oauth-authorizing"
			>
				<Spinner aria-hidden="true" />
				<span>Starting authorization…</span>
			</div>

			<DialogFooter>
				<Button type="button" variant="outline" onClick={onBack}>
					Back
				</Button>
				<Button type="button" variant="ghost" onClick={onCancel}>
					Cancel
				</Button>
			</DialogFooter>
		</>
	);
}

function OAuthAutoView({
	authorization,
	failed,
	onRetry,
	onOpenExternal,
	onCopyText,
	onBack,
	onCancel,
}: {
	readonly authorization: AiProviderOAuthAuthorization;
	readonly failed?: string | undefined;
	readonly onRetry: () => void;
	readonly onOpenExternal: (url: string) => void;
	readonly onCopyText: (text: string) => void;
	readonly onBack: () => void;
	readonly onCancel: () => void;
}) {
	const [copied, setCopied] = useState<"code" | "url" | null>(null);
	const confirmationCode = extractConfirmationCode(authorization.instructions);

	const copyValue = (kind: "code" | "url", value: string) => {
		onCopyText(value);
		setCopied(kind);
	};

	return (
		<>
			<div className="flex flex-col gap-4" data-qa-id="kilo-providers-oauth-auto">
				{failed ? (
					<Alert variant="destructive" data-qa-id="kilo-providers-oauth-error">
						<CircleAlertIcon aria-hidden="true" />
						<AlertTitle>{failed}</AlertTitle>
						<AlertAction>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={onRetry}
								data-qa-id="kilo-providers-oauth-retry"
							>
								<RefreshCwIcon data-icon="inline-start" />
								Try again
							</Button>
						</AlertAction>
					</Alert>
				) : (
					<>
						{confirmationCode ? (
							<div className="border-border bg-muted/40 flex items-center justify-between gap-3 rounded-lg border px-4 py-3">
								<div className="flex flex-col gap-0.5">
									<span className="text-muted-foreground text-xs font-medium">
										Confirmation code
									</span>
									<span
										className="font-mono text-lg font-semibold tracking-wider select-all"
										data-qa-id="kilo-providers-oauth-device-code"
									>
										{confirmationCode}
									</span>
								</div>
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => copyValue("code", confirmationCode)}
									data-qa-id="kilo-providers-oauth-copy-code"
								>
									{copied === "code" ? (
										<CheckIcon data-icon="inline-start" />
									) : (
										<CopyIcon data-icon="inline-start" />
									)}
									{copied === "code" ? "Copied" : "Copy code"}
								</Button>
							</div>
						) : authorization.instructions ? (
							<p className="text-muted-foreground text-sm">{authorization.instructions}</p>
						) : null}

						{authorization.url ? (
							<div className="flex flex-wrap items-center gap-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => onOpenExternal(authorization.url)}
									data-qa-id="kilo-providers-oauth-open-browser"
								>
									<ExternalLinkIcon data-icon="inline-start" />
									Open browser
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() => copyValue("url", authorization.url)}
									data-qa-id="kilo-providers-oauth-copy-url"
								>
									{copied === "url" ? (
										<CheckIcon data-icon="inline-start" />
									) : (
										<CopyIcon data-icon="inline-start" />
									)}
									{copied === "url" ? "Link copied" : "Copy link"}
								</Button>
							</div>
						) : null}

						<div className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
							<Spinner aria-hidden="true" />
							<span>Waiting for authorization…</span>
						</div>
					</>
				)}
			</div>

			<DialogFooter>
				<Button type="button" variant="outline" onClick={onBack}>
					Back
				</Button>
				<Button type="button" variant="ghost" onClick={onCancel}>
					Cancel
				</Button>
			</DialogFooter>
		</>
	);
}

function OAuthCodeView({
	methodLabel,
	authorization,
	onOpenExternal,
	onSubmit,
	onConnected,
	onBack,
}: {
	readonly methodLabel: string;
	readonly authorization: AiProviderOAuthAuthorization;
	readonly onOpenExternal: (url: string) => void;
	readonly onSubmit: (code: string) => Promise<void>;
	readonly onConnected: () => void;
	readonly onBack: () => void;
}) {
	const codeId = useId();
	const [code, setCode] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const trimmed = code.trim();
		if (!trimmed) {
			setError("Authorization code is required");
			return;
		}
		setSubmitting(true);
		setError(null);
		onSubmit(trimmed)
			.then(
				() => {
					if (mounted.current) onConnected();
				},
				(reason: unknown) => {
					if (mounted.current) setError(errorMessage(reason));
				},
			)
			.finally(() => {
				if (mounted.current) setSubmitting(false);
			});
	};

	return (
		<form
			onSubmit={handleSubmit}
			className="flex flex-col gap-4"
			data-qa-id="kilo-providers-oauth-code"
		>
			{authorization.instructions ? (
				<p className="text-muted-foreground text-sm">{authorization.instructions}</p>
			) : null}

			{authorization.url ? (
				<div>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => onOpenExternal(authorization.url)}
						data-qa-id="kilo-providers-oauth-open-browser"
					>
						<ExternalLinkIcon data-icon="inline-start" />
						Open authorization page
					</Button>
				</div>
			) : null}

			<Field data-invalid={Boolean(error) || undefined}>
				<FieldLabel htmlFor={codeId}>{methodLabel} authorization code</FieldLabel>
				<Input
					id={codeId}
					value={code}
					placeholder="Paste authorization code"
					autoComplete="off"
					spellCheck={false}
					autoFocus
					disabled={submitting}
					aria-invalid={Boolean(error)}
					data-qa-id="kilo-providers-oauth-code-input"
					onChange={(event) => {
						setCode(event.target.value);
						if (error) setError(null);
					}}
				/>
				{error ? <FieldError>{error}</FieldError> : null}
			</Field>

			<DialogFooter>
				<Button type="button" variant="outline" disabled={submitting} onClick={onBack}>
					Back
				</Button>
				<Button type="submit" disabled={submitting} data-qa-id="kilo-providers-connect">
					{submitting ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
					{submitting ? "Connecting…" : "Connect"}
				</Button>
			</DialogFooter>
		</form>
	);
}
