import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import {
  defineStorageAdapter,
  storageAdapterExtensionPoint,
  type RegisteredStorageAdapter,
} from "@checkstack/storage-backend-api";
import { STORAGE_POSTGRES_MAX_OBJECT_BYTES } from "@checkstack/storage-common";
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
    id: POSTGRES_ADAPTER_ID,
    label: "PostgreSQL",
    icon: "Database",
    description:
      "Keeps small files in the database of Checkstack. Works without any setup.",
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
      "Nothing: it uses the database that Checkstack already runs on",
    ],
    pros: [
      "No setup and no extra service",
      "Backed up with the database",
      "Every server finds the same files",
    ],
    cons: [
      "Small files only, up to 25 MB each",
      "The database and its backups get larger",
    ],
    config: new Versioned({ version: 1, schema: z.object({}) }),
    connect: () => createPostgresBackend({ db }),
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
