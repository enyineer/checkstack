import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import {
  STORAGE_POSTGRES_MAX_OBJECT_BYTES,
  defineStorageAdapter,
  storageAdapterExtensionPoint,
  type RegisteredStorageAdapter,
} from "@checkstack/storage-backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { createPostgresBackend } from "./postgres-backend";
import { POSTGRES_ADAPTER_ID, pluginMetadata } from "./plugin-metadata";
import * as schema from "./schema";

/**
 * The adapter over a database handle. Exported so the platform's guards and
 * tests can inspect exactly what the plugin contributes.
 */
export function createPostgresStorageAdapter({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): RegisteredStorageAdapter {
  return defineStorageAdapter({
    adapter: {
      id: POSTGRES_ADAPTER_ID,
      label: "Postgres",
      icon: "Database",
      description:
        "Keeps small files in the Checkstack database. Works out of the box; never used for large files.",
      // Small files only: a large-class namespace can never resolve to this adapter.
      sizeClasses: ["small"],
      capabilities: {
        maxObjectBytes: STORAGE_POSTGRES_MAX_OBJECT_BYTES,
        supportsMultipart: false,
        sharedAcrossPods: "yes",
        // The platform default for small files until an administrator chooses
        // another adapter (the platform names no adapter id).
        defaultFor: ["small"],
      },
      requirements: [
        "Nothing: it uses the database Checkstack already runs on",
      ],
      pros: [
        "Zero setup and no extra service",
        "Backed up with the database",
        "Every instance sees the same files",
      ],
      cons: [
        "25 MB per file at most, small files only",
        "Grows the database and its backups",
      ],
      config: new Versioned({ version: 1, schema: z.object({}) }),
      connect: () => createPostgresBackend({ db }),
    },
  });
}

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      deps: { logger: coreServices.logger },
      init: async ({ database, logger }) => {
        env
          .getExtensionPoint(storageAdapterExtensionPoint)
          .register(createPostgresStorageAdapter({ db: database }));
        logger.debug("Postgres storage adapter registered.");
      },
    });
  },
});

export { createPostgresBackend } from "./postgres-backend";
export { storagePostgresObject } from "./schema";
export { pluginMetadata, POSTGRES_ADAPTER_ID } from "./plugin-metadata";
