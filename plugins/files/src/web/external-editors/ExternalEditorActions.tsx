import { ChevronDownIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, useState } from "react";

import { useContextKey, useDomainObject } from "@kilo-desktop/kernel/web";
import { Workspaces } from "@kilo-desktop/plugin-work-sessions/contracts";
import { Button } from "@kilo-desktop/ui/components/button";
import { ButtonGroup } from "@kilo-desktop/ui/components/button-group";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@kilo-desktop/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kilo-desktop/ui/components/tooltip";
import {
	fileManagerName,
	revealInFileManagerLabel,
} from "@kilo-desktop/ui/lib/reveal-in-file-manager";

import { Documents } from "../../contracts/index.js";
import type { ExternalEditorId } from "../../contracts/models.js";
import { absoluteFilePath } from "../../contracts/panes.js";
import { documentsUnavailable } from "../documents.js";
import {
	externalEditorLabel,
	externalEditorsQuery,
	installedInOrder,
} from "./external-editor-list.js";
import { EXTERNAL_EDITOR_ICONS, fileManagerIcon } from "./ExternalEditorIcons.js";

const PREFERRED_EXTERNAL_EDITOR_STORAGE_KEY = "files.preferredExternalEditor";

/**
 * The OS file manager as an "open in" target, listed after the editors as
 * t3code does. Web-only: it reveals through kilo.work-sessions' workspaces
 * rather than launching anything from kilo.files' main.
 */
export const FILE_MANAGER_TARGET = "file-manager";
export type OpenTarget = ExternalEditorId | typeof FILE_MANAGER_TARGET;

const isFileManager = (target: OpenTarget | null): target is typeof FILE_MANAGER_TARGET =>
	target === FILE_MANAGER_TARGET;

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : "The file operation failed.";
}

function preferredOpenTarget(availableTargets: readonly OpenTarget[]): OpenTarget | null {
	try {
		const stored = localStorage.getItem(PREFERRED_EXTERNAL_EDITOR_STORAGE_KEY);
		const storedTarget = availableTargets.find((target) => target === stored);
		if (storedTarget) return storedTarget;
	} catch {
		// An unavailable storage backend should not prevent launching an editor.
	}
	return availableTargets[0] ?? null;
}

export interface ExternalEditorActionsModel {
	/** Installed editors in `EXTERNAL_EDITORS` order, then the file manager when offered; null while loading. */
	readonly availableTargets: readonly OpenTarget[] | null;
	readonly preferredTarget: OpenTarget | null;
	readonly error: string | null;
	open(target: OpenTarget): Promise<void>;
}

export function useExternalEditorActions({
	workspaceDirectory,
	relativePath,
}: {
	readonly workspaceDirectory?: string;
	readonly relativePath?: string | null;
}): ExternalEditorActionsModel {
	const documents = useDomainObject(Documents);
	const workspaces = useDomainObject(Workspaces);
	const desktop = useContextKey("kernel/desktop");
	const [actionError, setActionError] = useState<string | null>(null);
	const [preferredTargetOverride, setPreferredTargetOverride] = useState<OpenTarget | null>(null);
	const editorsQuery = useQuery({
		...externalEditorsQuery(documents),
		enabled: documents !== null,
	});
	const offersFileManager = Boolean(desktop) && workspaces !== null;
	const availableTargets: readonly OpenTarget[] | null = editorsQuery.data
		? [
				...installedInOrder(editorsQuery.data.editors),
				...(offersFileManager ? [FILE_MANAGER_TARGET as OpenTarget] : []),
			]
		: null;
	const preferredTarget =
		preferredTargetOverride && availableTargets?.includes(preferredTargetOverride)
			? preferredTargetOverride
			: availableTargets
				? preferredOpenTarget(availableTargets)
				: null;
	const error = actionError ?? (editorsQuery.error ? errorMessage(editorsQuery.error) : null);

	const launch = async (target: OpenTarget, directory: string, path: string) => {
		if (isFileManager(target)) {
			if (!workspaces) throw new Error("Revealing files is unavailable.");
			await workspaces.methods.revealInFileManager({ path: absoluteFilePath(directory, path) });
			return;
		}
		if (!documents) documentsUnavailable();
		await documents.methods.openExternalEditor({
			workspaceDirectory: directory,
			relativePath: path,
			editor: target,
		});
	};

	const open = async (target: OpenTarget) => {
		if (!workspaceDirectory || !relativePath) return;
		setActionError(null);
		try {
			await launch(target, workspaceDirectory, relativePath);
			try {
				localStorage.setItem(PREFERRED_EXTERNAL_EDITOR_STORAGE_KEY, target);
			} catch {
				// Launch success does not depend on remembering the preference.
			}
			setPreferredTargetOverride(target);
		} catch (launchError) {
			setActionError(errorMessage(launchError));
		}
	};

	return { availableTargets, preferredTarget, error, open };
}

const FileManagerIcon = fileManagerIcon();

function OpenTargetIcon({
	target,
	...props
}: { readonly target: OpenTarget } & ComponentProps<typeof FileManagerIcon>) {
	if (isFileManager(target)) return <FileManagerIcon data-editor-icon={target} {...props} />;
	const EditorIcon = EXTERNAL_EDITOR_ICONS[target];
	return <EditorIcon data-editor-icon={target} {...props} />;
}

function targetLabel(target: OpenTarget): string {
	return isFileManager(target) ? fileManagerName() : externalEditorLabel(target);
}

function openLabelFor(target: OpenTarget | null): string {
	if (!target) return "Open file in preferred editor";
	if (isFileManager(target)) return revealInFileManagerLabel();
	return `Open file in ${targetLabel(target)}`;
}

export function ExternalEditorActions({
	model: { availableTargets, preferredTarget, open },
}: {
	readonly model: ExternalEditorActionsModel;
}) {
	const openLabel = openLabelFor(preferredTarget);

	return (
		<ButtonGroup aria-label="Open in external editor">
			<Tooltip disableHoverablePopup>
				<TooltipTrigger
					render={
						<Button
							aria-label={openLabel}
							data-qa-id="files-open-external-editor"
							disabled={!preferredTarget}
							onClick={() => {
								if (preferredTarget) void open(preferredTarget);
							}}
							size="sm"
							variant="outline"
						/>
					}
				>
					{preferredTarget ? (
						<OpenTargetIcon aria-hidden="true" data-icon="inline-start" target={preferredTarget} />
					) : null}
					<span className="sr-only">Open</span>
				</TooltipTrigger>
				<TooltipContent side="bottom">{openLabel}</TooltipContent>
			</Tooltip>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label="Choose external editor"
							data-qa-id="files-external-editor-menu"
							disabled={availableTargets === null}
							size="icon-sm"
							variant="outline"
						/>
					}
				>
					<ChevronDownIcon aria-hidden="true" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuGroup>
						{availableTargets?.length === 0 ? (
							<DropdownMenuItem disabled>No installed editors found</DropdownMenuItem>
						) : null}
						{availableTargets?.map((target) => (
							<DropdownMenuItem
								key={target}
								data-qa-id={`files-external-editor-${target}`}
								onClick={() => void open(target)}
							>
								<OpenTargetIcon aria-hidden="true" target={target} />
								{targetLabel(target)}
							</DropdownMenuItem>
						))}
					</DropdownMenuGroup>
				</DropdownMenuContent>
			</DropdownMenu>
		</ButtonGroup>
	);
}
