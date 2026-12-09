import { DialogDescription, DialogHeader, DialogTitle } from "@kilo-desktop/ui/components/dialog";

import { useCatalogAccess } from "./use-catalog-access";

/**
 * The catalog dialog's title and description, naming the catalog's source
 * when known.
 */
export function ModelCatalogDialogHeader({ source }: { source?: string | undefined }) {
	const { title } = useCatalogAccess(source);
	return (
		<DialogHeader className="px-4 pt-4 pr-3 pb-6 text-left">
			<DialogTitle>{title === null ? "Local Model Catalog" : `${title} Model Catalog`}</DialogTitle>
			<DialogDescription className="text-sm leading-tight">
				{title === null
					? "Browse models and add them to your local model server."
					: `Browse models from ${title} and add them to your local model server.`}
			</DialogDescription>
		</DialogHeader>
	);
}
