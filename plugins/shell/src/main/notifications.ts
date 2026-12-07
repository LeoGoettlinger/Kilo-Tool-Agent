import { type PluginSdk } from "@kilo-desktop/kernel";

import { Navigation, Notifications, type Notice } from "../contracts";
import { createWindowTarget } from "./window-target";

/**
 * Toasts and notices, in main so main-process plugins can raise them too. A
 * toast is only an event for one window (resolved like navigation requests;
 * windows with a frame are those navigation knows). Notices are state: each
 * is keyed `<plugin>/<id>`, so a plugin posting the same id replaces its own
 * notice and never another plugin's. `dismiss` takes that key, or the
 * caller's own id.
 */
export function provideNotifications(sdk: PluginSdk): void {
	sdk.domainObjects.provide(Notifications, (ctx) => {
		const target = createWindowTarget(ctx, {
			frameWindows: () => Object.keys(ctx.domainObjects.get(Navigation)?.getState().windows ?? {}),
		});

		return {
			initialState: { notices: {} },
			methods: {
				toast: ({ windowId, ...content }, caller) => {
					ctx.emit("toast", {
						...content,
						windowId: target(windowId, caller),
						pluginId: caller.pluginId,
					});
				},
				post: ({ id, ...content }, caller) => {
					const key = `${caller.pluginId}/${id ?? crypto.randomUUID()}`;
					const notice: Notice = {
						...content,
						id: key,
						pluginId: caller.pluginId,
						createdAt: Date.now(),
					};
					ctx.setState({ notices: { ...ctx.state.notices, [key]: notice } });
					return key;
				},
				dismiss: ({ id }, caller) => {
					const { notices } = ctx.state;
					const key = id in notices ? id : `${caller.pluginId}/${id}`;
					const { [key]: dismissed, ...rest } = notices;
					if (dismissed) ctx.setState({ notices: rest });
				},
			},
		};
	});
}
