import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import {
  defineStorageAdapter,
  storageAdapterExtensionPoint,
} from "@checkstack/storage-backend-api";
import { localConfigSchema, resolveDirectory } from "./config";
import { createLocalBackend } from "./local-backend";
import { LOCAL_ADAPTER_ID, pluginMetadata } from "./plugin-metadata";

/**
 * The adapter, ready to register. Exported so the platform's tests and the
 * smoke tests drive the same object the plugin contributes.
 */
export const localStorageAdapter = defineStorageAdapter({
  adapter: {
    id: LOCAL_ADAPTER_ID,
    label: "Local folder",
    icon: "HardDrive",
    description:
      "Keeps files in a folder on the host: the data volume of a single instance, or a shared mount (NFS, a ReadWriteMany volume) for several.",
    sizeClasses: ["small", "large"],
    capabilities: {
      maxObjectBytes: null,
      supportsMultipart: false,
      // Whether the folder is shared depends on how it is mounted: each
      // instance reports what it can see and the page warns when they differ.
      sharedAcrossPods: "verify",
      defaultFor: [],
    },
    requirements: [
      "A writable folder on the host (a volume mounted into the container)",
      "With more than one instance: the SAME shared volume on every instance",
    ],
    pros: [
      "No extra service to run",
      "Fast on local disks, no network round trip",
      "Streams large files with the memory of one chunk",
    ],
    cons: [
      "Several instances see each other's files only on a shared volume (checked and reported)",
      "No built-in replication or backup: back up the folder yourself",
    ],
    config: new Versioned({ version: 1, schema: localConfigSchema }),
    connect: ({ config }) =>
      createLocalBackend({ root: resolveDirectory({ config }) }),
  },
});

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        env
          .getExtensionPoint(storageAdapterExtensionPoint)
          .register(localStorageAdapter);
        logger.debug("Local folder storage adapter registered.");
      },
    });
  },
});

export { createLocalBackend, objectPath } from "./local-backend";
export {
  localConfigSchema,
  defaultStorageDirectory,
  resolveDirectory,
} from "./config";
export { pluginMetadata, LOCAL_ADAPTER_ID } from "./plugin-metadata";
