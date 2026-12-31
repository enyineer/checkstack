import type { ConfigService, SafeDatabase } from "@checkstack/backend-api";
import { parseQualifiedId } from "@checkstack/common";
import type {
  RegisteredStorageAdapter,
  StorageService,
} from "@checkstack/storage-backend-api";
import { createAdapterConfigStore } from "./adapter-config";
import { createAdapterRegistry } from "./adapter-registry";
import type { AdapterSecretResolver } from "./adapter-secrets";
import { createConnectionPool } from "./connection-pool";
import { createNamespaceRegistry } from "./namespace-registry";
import { createObjectIndex } from "./object-index";
import type * as schema from "./schema";
import {
  bindStorageService,
  createAdapterConnector,
  createStorageService,
} from "./storage-service";

/**
 * The storage service OUTSIDE the running app: the same object index, adapter
 * settings and streaming service the plugin builds in `init`, over a database
 * connection and a config reader the caller provides. For a one-shot process
 * that must read and fill the same shared storage as the app (the speech
 * library's init-container prefetch), without booting the plugin host.
 *
 * `db` must be scoped to this plugin's schema (`plugin_storage`) and `config` to
 * its config rows; `secrets` reads the secrets the settings refer to. `owner` is the plugin the process acts for: namespaces it
 * registers belong to that plugin (the prefetch acts for the voice plugin, which
 * owns the `voice-speech` namespace in the app). Call `close()` when done to
 * release the adapter connections.
 */
export function createHeadlessStorageService({
  db,
  config,
  secrets,
  adapters,
  owner,
  warn = () => {},
}: {
  db: SafeDatabase<typeof schema>;
  config: ConfigService;
  secrets: AdapterSecretResolver;
  adapters: readonly RegisteredStorageAdapter[];
  owner: { pluginId: string };
  warn?: (message: string) => void;
}): { storage: StorageService; close: () => Promise<void> } {
  const registry = createAdapterRegistry();
  for (const adapter of adapters) {
    // An adapter id is `<pluginId>.<localId>`: the plugin that contributes it.
    const pluginId = parseQualifiedId({ id: adapter.id })?.pluginId;
    if (pluginId === undefined) {
      throw new Error(
        `Storage adapter id "${adapter.id}" is not qualified with its plugin.`,
      );
    }
    registry.register({ adapter, owner: { pluginId } });
  }
  const namespaces = createNamespaceRegistry();
  const pool = createConnectionPool();
  const configs = createAdapterConfigStore({
    config,
    registry,
    readLegacyIds: true,
  });
  const core = createStorageService({
    namespaces,
    configs,
    index: createObjectIndex({ db }),
    connect: createAdapterConnector({ registry, configs, secrets, pool }),
    warn,
  });
  return {
    storage: bindStorageService({ core, namespaces, owner }),
    close: () => pool.closeAll(),
  };
}
