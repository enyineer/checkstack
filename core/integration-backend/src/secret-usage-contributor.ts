import { resolveRoute } from "@checkstack/common";
import {
  integrationAccess,
  integrationRoutes,
  pluginMetadata,
} from "@checkstack/integration-common";
import {
  collectSecretReferenceCandidates,
  type SecretReferenceCandidate,
  type SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import type { RawConnectionConfig } from "./connection-store";

/** PURE: map raw connection configs to secret reference candidates. */
export function connectionsToSecretCandidates({
  connections,
  secretNames,
}: {
  connections: readonly RawConnectionConfig[];
  secretNames?: readonly string[];
}): SecretReferenceCandidate[] {
  return collectSecretReferenceCandidates({
    objects: connections.map((connection) => ({
      id: connection.id,
      name: connection.name,
      href: resolveRoute(integrationRoutes.routes.connections, {
        providerId: connection.providerId,
      }),
      value: connection.config,
    })),
    objectType: `${pluginMetadata.pluginId}.connection`,
    secretNames,
  });
}

/**
 * Integrations report connections whose stored config references a secret
 * through a `${{ secrets.NAME }}` template. Inline credentials migrated to
 * internal secrets are platform markers, not templates, so they never appear.
 * Visible to callers holding the integration read rule; others get counts.
 */
export function createIntegrationSecretReferenceContributor({
  listRawConnectionConfigs,
}: {
  listRawConnectionConfigs: () => Promise<RawConnectionConfig[]>;
}): SecretReferenceContributor {
  return {
    sourceId: "integration",
    kindLabel: "Integration connection",
    access: { pluginMetadata, rule: integrationAccess.read },
    async listReferences({ secretNames }) {
      const connections = await listRawConnectionConfigs();
      return connectionsToSecretCandidates({ connections, secretNames });
    },
  };
}
