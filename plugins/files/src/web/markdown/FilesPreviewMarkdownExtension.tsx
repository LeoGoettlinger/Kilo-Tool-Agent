import type { MarkdownRendererExtension } from "@kilo-desktop/ui/lib/markdown-extension";

import { FileLinkChip } from "./FileLinkChip.js";
import {
	createFileMarkdownExtension,
	type FileMarkdownLinkProps,
} from "./file-markdown-extension.js";

interface PreviewFileLinkContext {
	readonly onOpenFile: (relativePath: string) => void;
	readonly workSessionId?: string;
}

function PreviewFileLink({
	fileTarget,
	linkContext,
	parentSuffix,
	requiresWorkspaceFile: _requiresWorkspaceFile,
	...props
}: FileMarkdownLinkProps<PreviewFileLinkContext>) {
	return (
		<FileLinkChip
			{...props}
			fileTarget={fileTarget}
			onOpenFile={(file) => linkContext.onOpenFile(file.relativePath)}
			{...(linkContext.workSessionId
				? { resourceMenu: { workSessionId: linkContext.workSessionId } }
				: {})}
			{...(parentSuffix ? { parentSuffix } : {})}
		/>
	);
}

export function createFilesPreviewMarkdownExtension({
	workspaceDirectory,
	relativePath,
	onOpenFile,
	workSessionId,
}: {
	readonly workspaceDirectory: string;
	readonly relativePath: string;
	readonly onOpenFile: (relativePath: string) => void;
	readonly workSessionId?: string;
}): MarkdownRendererExtension {
	return createFileMarkdownExtension({
		workspaceFolders: [{ path: workspaceDirectory, isPrimary: true }],
		relativeTo: relativePath,
		linkContext: {
			onOpenFile,
			...(workSessionId ? { workSessionId } : {}),
		},
		Link: PreviewFileLink,
	});
}
