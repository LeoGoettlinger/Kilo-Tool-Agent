import type { QueryClient } from "@tanstack/react-query";

import type { PluginSdk } from "@kilo-desktop/kernel";
import { Composer } from "@kilo-desktop/plugin-chat/contracts";
import { Notifications } from "@kilo-desktop/plugin-shell/contracts";
import {
	resolvePathInFolders,
	ResourceAction,
	singleResource,
	type ResourceActionTarget,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import { Documents } from "../contracts/index.js";
import { externalEditorIdSchema } from "../contracts/models.js";
import { basename, FILE_OBJECT_TYPE } from "../contracts/panes.js";
import { foldersOfWorkSession } from "../shared/session-folders.js";
import {
	cachedInstalledEditors,
	externalEditorLabel,
	externalEditorsQuery,
} from "./external-editors/external-editor-list.js";
import { FILE_MENTION_SOURCE, fileMentionId } from "./mentions/file-mention.js";
import { toastError } from "./report-error.js";

/** The file or folder a target names, with where it sits in the work session's folders. */
function located(sdk: PluginSdk, target: ResourceActionTarget) {
	const resource = singleResource(target);
	if (resource?.ref.type !== FILE_OBJECT_TYPE || !resource.ref.id) return null;
	const folders = foldersOfWorkSession(sdk, target.workSessionId);
	const resolved = resolvePathInFolders(folders, resource.ref.id);
	return {
		path: resource.ref.id,
		directory: resource.directory === true,
		folders,
		inFolder: resolved?.relativePath ? resolved : null,
	};
}

/**
 * kilo.files' resource actions, offered wherever a file or folder is shown
 * (the explorer's menu, a tab's menu): open it in an installed external
 * editor, and add it to the work session's composer as an `@` mention.
 * The editors are listed once, when `documents` arrives, so the menu can
 * offer them at once: `choices` only reads that cache, as menus call it
 * while rendering.
 */
export function implementFilesResourceActions(sdk: PluginSdk, queries: QueryClient): void {
	const toast = (title: string) => (error: unknown) =>
		toastError(sdk.domainObjects.get(Notifications), title, error);
	sdk.extensions.implementWith(ResourceAction, "open-with", (ctx) => {
		ctx.domainObjects.track(Documents, {
			added: (documents) => void queries.prefetchQuery(externalEditorsQuery(documents)),
			removed: () => {},
		});
		return {
			appliesTo: (target) => located(sdk, target)?.inFolder != null,
			choices: () =>
				(cachedInstalledEditors(queries) ?? []).map((id) => ({
					id,
					title: externalEditorLabel(id),
				})),
			run: async (target, choiceId) => {
				const inFolder = located(sdk, target)?.inFolder;
				const editor = externalEditorIdSchema.safeParse(choiceId);
				const documents = ctx.domainObjects.get(Documents);
				if (!inFolder || !editor.success || !documents) return;
				await documents.methods
					.openExternalEditor({ ...inFolder, editor: editor.data })
					.catch(toast(`Could not open in ${externalEditorLabel(editor.data)}`));
			},
		};
	});

	sdk.extensions.implement(ResourceAction, "add-to-chat", {
		appliesTo: (target) =>
			located(sdk, target) !== null && sdk.domainObjects.get(Composer) !== null,
		run: async (target) => {
			const file = located(sdk, target);
			const composer = sdk.domainObjects.get(Composer);
			if (!file || !composer) return;
			await composer.methods
				.insertMention({
					workSessionId: target.workSessionId,
					source: FILE_MENTION_SOURCE,
					id: fileMentionId(file.path, file.folders, file.directory),
					label: basename(file.path),
				})
				.catch(toast("Could not add to chat"));
		},
	});
}
