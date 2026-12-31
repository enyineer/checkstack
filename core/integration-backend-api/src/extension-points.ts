import { pluginMetadata } from "@checkstack/integration-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { IntegrationProvider } from "./provider";

export interface IntegrationProviderExtensionPoint {
  register<TConnection = undefined>(
    provider: IntegrationProvider<TConnection>,
  ): void;
}

/**
 * Register an integration provider: connection metadata, dropdown resolvers
 * and a connection test.
 */
export const integrationProviderExtensionPoint =
  createExtensionPoint<IntegrationProviderExtensionPoint>({
    plugin: pluginMetadata,
    id: "provider",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description:
      "Register an integration provider: connection metadata, dropdown resolvers and a connection test.",
    since: "1.0.0",
  });
