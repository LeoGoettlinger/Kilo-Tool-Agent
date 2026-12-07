import { useId, useState } from "react";

import type { AiProvider } from "@kilo-desktop/plugin-core/contracts";
import { Button } from "@kilo-desktop/ui/components/button";
import { Field, FieldError, FieldLabel } from "@kilo-desktop/ui/components/field";
import { Spinner } from "@kilo-desktop/ui/components/spinner";

import { ApiKeyField } from "./ApiKeyField";

/**
 * Inline editor for a catalog provider's API key, shown in its expanded row.
 * The stored key never leaves kilo.core, so the field starts empty and saving
 * replaces it.
 */
export function ProviderApiKeyEditor({
	provider,
	pending,
	error,
	onCancel,
	onSubmit,
}: {
	provider: AiProvider;
	pending: boolean;
	error: string | null;
	onCancel(): void;
	onSubmit(apiKey: string): Promise<void>;
}) {
	const inputId = useId();
	const [apiKey, setApiKey] = useState("");
	const [requiredError, setRequiredError] = useState<string | null>(null);
	const shownError = requiredError ?? error;

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const trimmed = apiKey.trim();
		if (!trimmed) {
			setRequiredError("API key is required");
			return;
		}
		setRequiredError(null);
		void onSubmit(trimmed);
	};

	return (
		<form onSubmit={handleSubmit} className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h3 className="text-sm font-medium">Edit {provider.name}</h3>
				<p className="text-muted-foreground text-xs">Replace the stored API key.</p>
			</div>

			<Field data-invalid={Boolean(shownError) || undefined}>
				<FieldLabel htmlFor={inputId}>API key</FieldLabel>
				<ApiKeyField
					id={inputId}
					value={apiKey}
					placeholder="Enter a new API key"
					autoFocus
					disabled={pending}
					invalid={Boolean(shownError)}
					qaId="kilo-providers-edit-api-key"
					onChange={(next) => {
						setApiKey(next);
						if (requiredError) setRequiredError(null);
					}}
				/>
				{shownError ? <FieldError>{shownError}</FieldError> : null}
			</Field>

			<div className="flex items-center justify-end gap-2">
				<Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
					Cancel
				</Button>
				<Button type="submit" disabled={pending} data-qa-id="kilo-providers-edit-save">
					{pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
					{pending ? "Saving…" : "Save key"}
				</Button>
			</div>
		</form>
	);
}
