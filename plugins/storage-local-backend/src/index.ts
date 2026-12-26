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
  id: LOCAL_ADAPTER_ID,
  label: "Local folder",
  icon: "HardDrive",
  description:
    "Keeps files in a folder on the server. With several servers, use a shared network folder.",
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
    "A folder Checkstack may write to (in Docker: a volume)",
    "With several servers: the same shared folder on every server",
  ],
  pros: [
    "No extra service to run",
    "Fast, because nothing goes over the network",
    "Very large files need little memory",
  ],
  cons: [
    "Several servers find each other's files only in a shared folder (Checkstack checks this)",
    "You back up the folder yourself",
  ],
  config: new Versioned({ version: 1, schema: localConfigSchema }),
  connect: ({ config }) =>
    createLocalBackend({ root: resolveDirectory({ config }) }),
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
