import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import type { EnvironmentLabel } from "../components/HealthCheckRunsTable";

/**
 * Resolves display names for run-row environment pills from ALL environments in
 * the instance, not just those currently assigned to a system. A run recorded
 * for an environment that was later UNASSIGNED still shows the environment's
 * name instead of its raw id; a truly DELETED environment isn't returned here,
 * so the run chip falls back to a "Removed environment" label.
 *
 * `isLoading` lets callers hold the run list until names are ready, so a
 * still-loading environment can't briefly render as "Removed environment".
 */
export function useEnvironmentLabels(): {
  environmentLabels: EnvironmentLabel[];
  isLoading: boolean;
} {
  const catalogClient = usePluginClient(CatalogApi);
  // Gated: environment read comes from a role; a team-scoped user without it
  // gets no labels instead of a guaranteed 403.
  // `readyData`: labels only (a failed or denied read falls back to the raw
  // "Removed environment" chip, never to an empty state).
  const read = catalogClient.listEnvironments.useGatedQuery({});
  return {
    environmentLabels: readyData(read) ?? [],
    isLoading: read.state === "loading",
  };
}
