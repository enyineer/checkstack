/**
 * A storage service wired the way the platform wires it, for ONE adapter, on a
 * shared Postgres schema. The speech smoke test builds it in the test process
 * and the reader script builds it again in a SEPARATE process: both see the
 * same object index (Postgres) and the same bytes (MinIO bucket / folder), the
 * way two Checkstack containers do.
 */
import type { SafeDatabase } from "../../core/backend-api/src";
import type { StorageService } from "../../core/storage-backend-api/src";
import { createAdapterConfigStore } from "../../core/storage-backend/src/adapter-config";
import { createAdapterRegistry } from "../../core/storage-backend/src/adapter-registry";
import { createNamespaceRegistry } from "../../core/storage-backend/src/namespace-registry";
import { createObjectIndex } from "../../core/storage-backend/src/object-index";
import * as storageSchema from "../../core/storage-backend/src/schema";
import { createConnectionPool } from "../../core/storage-backend/src/connection-pool";
import {
  bindStorageService,
  createAdapterConnector,
  createStorageService,
} from "../../core/storage-backend/src/storage-service";
import { createMemoryConfig, memorySecrets } from "../../core/storage-backend/src/test-support/memory";
import { localStorageAdapter } from "../../plugins/storage-local-backend/src/index";
import { s3StorageAdapter } from "../../plugins/storage-s3-backend/src/index";

/** Which adapter, with which settings (the shape the Storage page saves). */
export interface StorageTarget {
  /** The qualified adapter id (`S3_ADAPTER_ID`, `LOCAL_ADAPTER_ID`). */
  adapterId: string;
  input: Record<string, unknown>;
  /** The namespace this target keeps the speech artifacts in. */
  namespace: string;
}

export async function buildSpeechStorage({
  db,
  target,
}: {
  db: SafeDatabase<typeof storageSchema>;
  target: StorageTarget;
}): Promise<StorageService> {
  const registry = createAdapterRegistry();
  registry.register({
    adapter: localStorageAdapter,
    owner: { pluginId: "storage-local" },
  });
  registry.register({
    adapter: s3StorageAdapter,
    owner: { pluginId: "storage-s3" },
  });
  const namespaces = createNamespaceRegistry();
  const configs = createAdapterConfigStore({
    config: createMemoryConfig(),
    registry,
  });
  const core = createStorageService({
    namespaces,
    configs,
    index: createObjectIndex({ db }),
    connect: createAdapterConnector({
      registry,
      configs,
      secrets: memorySecrets({}),
      pool: createConnectionPool(),
    }),
    warn: () => {},
  });
  // The smoke test acts for the voice plugin, which owns the speech namespaces.
  const service = bindStorageService({
    core,
    namespaces,
    owner: { pluginId: "voice" },
  });
  service.registerNamespace({
    id: target.namespace, label: "Test title",
    sizeClass: "large",
    description: "Speech engines and models (smoke test)",
    listReferenced: async () => [],
  });
  await configs.save({ adapterId: target.adapterId, input: target.input });
  await configs.select({ sizeClass: "large", adapterId: target.adapterId });
  return service;
}
