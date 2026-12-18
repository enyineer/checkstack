import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import {
  defineStorageAdapter,
  storageAdapterExtensionPoint,
} from "@checkstack/storage-backend-api";
import { s3ConfigSchema, type S3Config } from "./config";
import { S3_ADAPTER_ID, pluginMetadata } from "./plugin-metadata";
import { createS3Backend, normalizePrefix } from "./s3-backend";
import { createS3Client } from "./s3-client";

/**
 * The adapter, ready to register. Exported so the smoke tests and the platform
 * drive the very object the plugin contributes.
 */
export const s3StorageAdapter = defineStorageAdapter<S3Config>({
  adapter: {
    id: S3_ADAPTER_ID,
    label: "S3-compatible storage",
    icon: "Cloud",
    description:
      "Keeps files in an S3 bucket: AWS S3, MinIO, Cloudflare R2 or Google Cloud Storage (interoperability keys). Built for large files and several instances.",
    sizeClasses: ["small", "large"],
    capabilities: {
      maxObjectBytes: null,
      supportsMultipart: true,
      sharedAcrossPods: "yes",
      defaultFor: [],
    },
    requirements: [
      "A bucket that already exists, and an access key with read, write, list and delete rights on it",
      "A network path from every Checkstack instance to the S3 endpoint (set a proxy or a custom certificate authority if your network needs one)",
    ],
    pros: [
      "Every instance sees the same files, nothing to mount",
      "Large files upload in parts and stream with the memory of one part",
      "Replication, versioning and backup are the bucket's job",
    ],
    cons: [
      "An extra service and credentials to run and rotate",
      "Network round trips on every read",
    ],
    config: new Versioned({ version: 1, schema: s3ConfigSchema }),
    connect: ({ config }) =>
      createS3Backend({
        client: createS3Client({
          ...(config.endpoint ? { endpoint: config.endpoint } : {}),
          region: config.region,
          bucket: config.bucket,
          forcePathStyle: config.forcePathStyle,
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
          ...(config.sessionToken ? { sessionToken: config.sessionToken } : {}),
          trustCheckstackCertificates: config.trustCheckstackCertificates,
          ...(config.caCertificate
            ? { caCertificate: config.caCertificate }
            : {}),
        }),
        prefix: normalizePrefix({ prefix: config.prefix }),
      }),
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
          .register(s3StorageAdapter);
        logger.debug("S3-compatible storage adapter registered.");
      },
    });
  },
});

export {
  createS3Backend,
  objectKey,
  normalizePrefix,
  DEFAULT_PART_BYTES,
} from "./s3-backend";
export { createS3Client, S3Error } from "./s3-client";
export { s3ConfigSchema, type S3Config } from "./config";
export { signRequest, uriEncode } from "./sigv4";
export { pluginMetadata, S3_ADAPTER_ID } from "./plugin-metadata";
