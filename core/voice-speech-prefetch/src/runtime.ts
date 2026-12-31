import {
  installGlobalFetchTrust,
  setOutboundProxyProvider,
  setOutboundTrustProvider,
  createSettingsService,
} from "@checkstack/backend-api/host";
import { type SecretResolverService } from "@checkstack/backend-api";
import {
  createNetworkService,
  readNetworkConfig,
} from "@checkstack/outbound-proxy-backend";
import { pluginMetadata as outboundProxyMetadata } from "@checkstack/outbound-proxy-common";
import {
  createLocalSecretBackend,
  schema as secretsSchema,
} from "@checkstack/secrets-backend-local";
import { createSecretResolverService } from "@checkstack/secrets-backend";
import {
  createHeadlessStorageService,
  storageSchema,
} from "@checkstack/storage-backend";
import { localStorageAdapter } from "@checkstack/storage-local-backend";
import { s3StorageAdapter } from "@checkstack/storage-s3-backend";
import { pluginMetadata as storageMetadata } from "@checkstack/storage-common";
import {
  createLibraryStore,
  createDatabaseLeases,
  createReconcilerStorage,
  newPodId,
  voiceSchema,
  speechNamespaceDefinition,
  type PrefetchDeps,
} from "@checkstack/voice-backend/library";
import { pluginMetadata as voiceMetadata } from "@checkstack/voice-common";
import { createDatabaseConfigReader } from "./config-reader";
import { openDatabase } from "./database";

/** The plugin id of the local secret backend (its package keeps the id private). */
const LOCAL_SECRETS_PLUGIN_ID = "secrets-backend-local";

export type PrefetchStore = ReturnType<typeof createLibraryStore>;

export interface PrefetchRuntime {
  /** The library's desired state (`speech_installs`). */
  store: PrefetchStore;
  /** The infrastructure the reconciler needs, minus the data volume and platform. */
  infrastructure: Pick<
    PrefetchDeps,
    "network" | "storage" | "leases" | "podId"
  >;
  close(): Promise<void>;
}

/**
 * Mirror credentials and storage access keys can be named platform secrets. The command reads the LOCAL
 * encrypted secret store (the default backend); a secret held by an external
 * backend (Vault) cannot be read from here and fails with that reason, so a
 * mirror without credentials, a typed access key, or the in-app install is the
 * way around it.
 */
function createLocalSecretResolver({
  backend,
}: {
  backend: ReturnType<typeof createLocalSecretBackend>;
}): SecretResolverService {
  return createSecretResolverService({
    secretStore: {
      async resolve(name) {
        const secret = await backend.get({ name });
        const value = secret?.value;
        if (value === undefined) {
          throw new Error(
            `Secret "${name}" is not in the local secret store. The prefetch cannot read an external secret backend (Vault).`,
          );
        }
        return value;
      },
    },
  });
}

/**
 * Build the SAME infrastructure the app's speech library runs on, from the
 * database: the outbound network service (mirror rules, proxy, trusted
 * certificates, mirror credentials; read from the shared settings on every
 * download), the shared `voice-speech` storage namespace and the database
 * download lease. Nothing here downloads on its own.
 */
export async function openPrefetchRuntime({
  connectionString,
  log = () => {},
}: {
  connectionString: string;
  log?: (message: string) => void;
}): Promise<PrefetchRuntime> {
  const database = openDatabase({ connectionString });

  // Settings: outbound-proxy rows of `plugin_configs`, read like the app reads them.
  const settings = createSettingsService({
    config: createDatabaseConfigReader({
      pool: database.publicPool,
      pluginId: outboundProxyMetadata.pluginId,
    }),
  });
  const loadConfig = () => readNetworkConfig({ settings });

  // Bare `fetch` (the S3 adapter's client, ...) trusts the configured certificates and proxy too.
  setOutboundTrustProvider(async () => {
    const config = await loadConfig();
    return config.trustedPem;
  });
  setOutboundProxyProvider(async () => {
    const config = await loadConfig();
    return { proxyUrl: config.proxyUrl, noProxy: config.noProxy };
  });
  const restoreFetch = installGlobalFetchTrust();

  const secrets = createLocalSecretResolver({
    backend: createLocalSecretBackend({
      db: database.scoped({
        pluginId: LOCAL_SECRETS_PLUGIN_ID,
        schema: secretsSchema,
      }),
    }),
  });
  const network = createNetworkService({
    loadConfig,
    secrets,
    listArtifacts: () => [],
    userAgent: () => "checkstack-speech-prefetch",
    logWarn: (message) => log(message),
  });

  // Storage: the platform's storage service over the same object index and adapter settings.
  // The prefetch acts for the voice plugin, which OWNS the `voice-speech` namespace in the app:
  // the same definition (minus the clean-up's reference list, which only the app runs) is
  // registered here, bound to the voice plugin, never under a name of its own.
  const { storage, close: closeStorage } = createHeadlessStorageService({
    db: database.scoped({
      pluginId: storageMetadata.pluginId,
      schema: storageSchema,
    }),
    config: createDatabaseConfigReader({
      pool: database.publicPool,
      pluginId: storageMetadata.pluginId,
    }),
    secrets,
    adapters: [localStorageAdapter, s3StorageAdapter],
    owner: { pluginId: voiceMetadata.pluginId },
    warn: (message) => log(`[storage] ${message}`),
  });
  storage.registerNamespace(speechNamespaceDefinition());

  const voiceDb = database.scoped({
    pluginId: voiceMetadata.pluginId,
    schema: voiceSchema,
  });
  return {
    store: createLibraryStore({ db: voiceDb }),
    infrastructure: {
      network,
      storage: createReconcilerStorage({ storage }),
      leases: createDatabaseLeases({ db: voiceDb }),
      podId: `prefetch-${newPodId()}`,
    },
    async close() {
      restoreFetch();
      setOutboundTrustProvider(undefined);
      setOutboundProxyProvider(undefined);
      await closeStorage();
      await database.close();
    },
  };
}
