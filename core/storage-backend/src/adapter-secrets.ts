import type { SecretResolverService } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveRoute,
  resolveText,
} from "@checkstack/common";
import {
  collectSecretReferenceCandidates,
  type SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import type { RegisteredStorageAdapter } from "@checkstack/storage-backend-api";
import {
  pluginMetadata,
  storageAccess,
  storageRoutes,
} from "@checkstack/storage-common";
import type { AdapterConfigStore } from "./adapter-config";
import type { AdapterRegistry } from "./adapter-registry";

/** The part of `coreServices.secrets` the storage platform needs. */
export type AdapterSecretResolver = Pick<
  SecretResolverService,
  "resolveBySchema"
>;

/**
 * The settings an adapter connects with: every `${{ secrets.NAME }}` in a
 * secret field replaced by the secret's value. The saved settings keep the
 * reference, so a rotated secret is used by the next operation.
 */
export async function resolveAdapterSecrets({
  secrets,
  adapter,
  config,
}: {
  secrets: AdapterSecretResolver;
  adapter: RegisteredStorageAdapter;
  config: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  try {
    const { resolved } = await secrets.resolveBySchema({
      value: config,
      schema: adapter.config.schema,
    });
    return resolved;
  } catch (error) {
    throw new Error(
      `A secret these settings refer to could not be read. ${extractErrorMessage(error)}`,
      { cause: error },
    );
  }
}

/** Reports the secrets the saved storage settings refer to. */
export function createStorageSecretReferenceContributor({
  registry,
  configs,
}: {
  registry: AdapterRegistry;
  configs: Pick<AdapterConfigStore, "load">;
}): SecretReferenceContributor {
  return {
    id: pluginMetadata.pluginId,
    label: "Storage",
    access: { pluginMetadata, rule: storageAccess.read },
    async listReferences({ secretNames }) {
      const objects = await Promise.all(
        registry.list().map(async (adapter) => ({
          id: adapter.id,
          name: resolveText(adapter.label),
          href: resolveRoute(storageRoutes.routes.adapter, {
            adapterId: adapter.id,
          }),
          value: await configs.load({ adapterId: adapter.id }),
        })),
      );
      return collectSecretReferenceCandidates({
        objects,
        objectType: `${pluginMetadata.pluginId}.adapter`,
        secretNames,
      });
    },
  };
}
