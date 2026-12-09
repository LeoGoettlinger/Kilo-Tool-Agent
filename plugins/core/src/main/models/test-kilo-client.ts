import type {
	KiloGlobalConfig,
	KiloModelsClient,
	KiloProviderAuthMethod,
	KiloProviderList,
	KiloProviderOAuthAuthorization,
} from "./kilo-models-client";

export interface FakeKiloClient {
	readonly client: KiloModelsClient;
	readonly calls: {
		readonly set: {
			aiProviderId: string;
			key: string;
			metadata?: Readonly<Record<string, string>>;
		}[];
		readonly oauthAuthorize: {
			aiProviderId: string;
			method: number;
			inputs?: Readonly<Record<string, string>>;
		}[];
		readonly oauthComplete: {
			aiProviderId: string;
			method: number;
			code?: string;
		}[];
		readonly remove: string[];
		readonly update: KiloGlobalConfig[];
		readonly order: string[];
		dispose: number;
		list: number;
		authMethods: number;
	};
	/** What `provider.list` returns next. */
	list: KiloProviderList;
	/** What `provider.auth` returns next. */
	authMethods: Readonly<Record<string, readonly KiloProviderAuthMethod[]>>;
	config: KiloGlobalConfig;
	/** What `provider.oauth.authorize` returns next. */
	oauthAuthorization: KiloProviderOAuthAuthorization;
	/** While set, `provider.list` fails with it. */
	listError?: Error;
	/** While set, `provider.list` waits for it. */
	listGate?: Promise<void>;
	/** While set, `provider.oauth.authorize` fails with it. */
	oauthAuthorizeError?: Error;
	/** While set, `provider.oauth.callback` waits for it (and rejects on abort). */
	oauthCompleteGate?: Promise<void>;
	/** While set, `provider.oauth.callback` fails with it. */
	oauthCompleteError?: Error;
}

/** A Kilo server's model API in memory: `global.config.update` merges entries one level deep. */
export function createFakeKiloClient(
	initial: {
		list?: KiloProviderList;
		config?: KiloGlobalConfig;
		authMethods?: Readonly<Record<string, readonly KiloProviderAuthMethod[]>>;
		oauthAuthorization?: KiloProviderOAuthAuthorization;
	} = {},
): FakeKiloClient {
	const fake: FakeKiloClient = {
		calls: {
			set: [],
			oauthAuthorize: [],
			oauthComplete: [],
			remove: [],
			update: [],
			order: [],
			dispose: 0,
			list: 0,
			authMethods: 0,
		},
		list: initial.list ?? { all: [], connected: [] },
		authMethods: initial.authMethods ?? {},
		config: structuredClone(initial.config ?? {}),
		oauthAuthorization: initial.oauthAuthorization ?? {
			url: "https://auth.example.com/authorize",
			method: "auto",
			instructions: "Complete authorization in your browser.",
		},
		client: {
			listAiProviders: async () => {
				fake.calls.list += 1;
				await fake.listGate;
				if (fake.listError) throw fake.listError;
				return fake.list;
			},
			listAiProviderAuthMethods: async () => {
				fake.calls.authMethods += 1;
				return fake.authMethods;
			},
			readGlobalConfig: async () => fake.config,
			updateGlobalConfig: async (config) => {
				fake.calls.update.push(config);
				fake.calls.order.push("update");
				const provider: Record<string, unknown> = { ...fake.config.provider };
				for (const [id, entry] of Object.entries(config.provider ?? {})) {
					if (entry === null) delete provider[id];
					else provider[id] = entry;
				}
				fake.config = { ...fake.config, provider };
			},
			setApiKey: async (aiProviderId, key, metadata) => {
				fake.calls.set.push({
					aiProviderId,
					key,
					...(metadata ? { metadata } : {}),
				});
				fake.calls.order.push("set");
			},
			authorizeAiProviderOAuth: async (aiProviderId, method, inputs) => {
				fake.calls.oauthAuthorize.push({
					aiProviderId,
					method,
					...(inputs ? { inputs } : {}),
				});
				fake.calls.order.push("oauthAuthorize");
				if (fake.oauthAuthorizeError) throw fake.oauthAuthorizeError;
				return fake.oauthAuthorization;
			},
			completeAiProviderOAuth: async (aiProviderId, method, code, signal) => {
				fake.calls.oauthComplete.push({
					aiProviderId,
					method,
					...(code ? { code } : {}),
				});
				fake.calls.order.push("oauthComplete");
				if (fake.oauthCompleteGate) {
					await new Promise<void>((resolve, reject) => {
						if (signal?.aborted) {
							reject(new Error("aborted"));
							return;
						}
						const onAbort = () => reject(new Error("aborted"));
						signal?.addEventListener("abort", onAbort, { once: true });
						void fake.oauthCompleteGate!.then(
							() => {
								signal?.removeEventListener("abort", onAbort);
								resolve();
							},
							(error: unknown) => {
								signal?.removeEventListener("abort", onAbort);
								reject(error);
							},
						);
					});
				}
				if (fake.oauthCompleteError) throw fake.oauthCompleteError;
			},
			removeApiKey: async (aiProviderId) => {
				fake.calls.remove.push(aiProviderId);
				fake.calls.order.push("remove");
			},
			disposeInstances: async () => {
				fake.calls.dispose += 1;
			},
		},
	};
	return fake;
}
