import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import { integrationProviderRegistry } from "@checkstack/integration-common";
import type { z } from "zod";

/** The part of a registry entry the validator reads. */
interface ConfiguredPart {
  qualifiedId: string;
  config?: { readonly schema: z.ZodType };
}

/**
 * The AI dry run's validator of integration connection configs: the config of
 * `integration.createConnection` / `updateConnection` is checked against the
 * provider's own connection schema.
 */
export function createIntegrationConfigValidator({
  providerRegistry,
  connectionProviderId,
}: {
  providerRegistry: {
    getProvider(qualifiedId: string): ConfiguredPart | undefined;
    getProviders(): ConfiguredPart[];
  };
  /** Provider id of an existing connection (undefined when it is gone). */
  connectionProviderId: (connectionId: string) => Promise<string | undefined>;
}): ConfigRegistryValidator {
  return {
    registry: integrationProviderRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = providerRegistry.getProvider(typeId)?.config?.schema;
      return schema;
    },
    configOf: ({ typeId }) =>
      versionedConfigOf({ config: providerRegistry.getProvider(typeId)?.config }),
    typeIds: () =>
      providerRegistry.getProviders().map((provider) => provider.qualifiedId),
    typeOfObject: ({ objectId }) => connectionProviderId(objectId),
  };
}
