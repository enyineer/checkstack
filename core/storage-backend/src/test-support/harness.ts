import {
  bytesToStream,
  sha256Hex,
  type RegisteredStorageAdapter,
  type StorageService,
} from "@checkstack/storage-backend-api";
import { parseQualifiedId } from "@checkstack/common";
import {
  createAdapterConfigStore,
  type AdapterConfigStore,
} from "../adapter-config";
import {
  createAdapterRegistry,
  type AdapterRegistry,
} from "../adapter-registry";
import { createConnectionPool, type ConnectionPool } from "../connection-pool";
import {
  createNamespaceRegistry,
  type NamespaceRegistry,
} from "../namespace-registry";
import type { ObjectIndex } from "../object-index";
import {
  bindStorageService,
  createAdapterConnector,
  createStorageService,
  type AdapterConnector,
  type StorageCore,
} from "../storage-service";
import type { AdapterSecretResolver } from "../adapter-secrets";
import {
  createMemoryConfig,
  createMemoryObjectIndex,
  memorySecrets,
} from "./memory";

export interface Harness {
  registry: AdapterRegistry;
  namespaces: NamespaceRegistry;
  configs: AdapterConfigStore;
  index: ObjectIndex & { rows: Map<string, unknown> };
  connect: AdapterConnector;
  pool: ConnectionPool;
  /** The service without namespace registration (what the platform's own jobs use). */
  core: StorageCore;
  /** The service as the plugin `ownerPluginId` sees it. */
  service: StorageService;
  warnings: string[];
}

/** The storage platform wired over in-memory fakes, with the given adapters installed. */
export function createHarness({
  adapters,
  ownerPluginId = "storage",
  secrets = memorySecrets({}),
}: {
  adapters: readonly RegisteredStorageAdapter[];
  /** The plugin the harness `service` is bound to (the namespaces' owner). */
  ownerPluginId?: string;
  secrets?: AdapterSecretResolver;
}): Harness {
  const pool = createConnectionPool();
  const registry = createAdapterRegistry({
    onRemoved: ({ adapterId }) => void pool.release({ adapterId }),
  });
  for (const adapter of adapters) {
    const pluginId =
      parseQualifiedId({ id: adapter.id })?.pluginId ?? "storage";
    registry.register({ adapter, owner: { pluginId } });
  }
  const namespaces = createNamespaceRegistry();
  const configs = createAdapterConfigStore({
    config: createMemoryConfig(),
    registry,
  });
  const index = createMemoryObjectIndex();
  const connect = createAdapterConnector({
    registry,
    configs,
    secrets,
    pool,
  });
  const warnings: string[] = [];
  const core = createStorageService({
    namespaces,
    configs,
    index,
    connect,
    warn: (message) => warnings.push(message),
  });
  const service = bindStorageService({
    core,
    namespaces,
    owner: { pluginId: ownerPluginId },
  });
  return {
    registry,
    namespaces,
    configs,
    index,
    connect,
    pool,
    core,
    service,
    warnings,
  };
}

export function payload({ text }: { text: string }) {
  const bytes = new TextEncoder().encode(text);
  return {
    bytes,
    sha256: sha256Hex({ bytes }),
    size: bytes.byteLength,
    stream: () => bytesToStream({ bytes }),
  };
}
