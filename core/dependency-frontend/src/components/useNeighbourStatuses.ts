import { useMemo } from "react";
import {
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
} from "@checkstack/frontend-api";
import type { StatusKind } from "@checkstack/common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { TriageApi, verdictsFromGroups } from "@checkstack/triage-common";
import { resolveUpstreamStatus } from "./upstreamStatus.logic";

/**
 * The real status (triage verdict + check health, the one system status
 * model) of a set of neighbouring systems, in two batched reads. A system
 * whose reads have not answered is absent from the map (no glyph), never
 * "up".
 */
export function useNeighbourStatuses({
  systemIds,
  enabled,
}: {
  systemIds: string[];
  enabled: boolean;
}): Map<string, StatusKind> {
  const healthClient = usePluginClient(HealthCheckApi);
  const triageClient = usePluginClient(TriageApi);
  const globalScope = useGlobalScopeOptional();
  const ids = useMemo(() => [...new Set(systemIds)], [systemIds]);
  const active = enabled && ids.length > 0;
  const health = readyData(
    healthClient.getBulkSystemHealthStatus.useGatedQuery(
      { systemIds: ids },
      { enabled: active },
    ),
  );
  const issues = readyData(
    triageClient.getIssues.useGatedQuery(
      {
        systemIds: ids,
        environmentId: globalScope?.environmentId ?? null,
        includeAcknowledged: true,
        includeSnoozed: true,
      },
      { enabled: active },
    ),
  );
  return useMemo(() => {
    const verdicts = issues
      ? verdictsFromGroups({ groups: issues.groups })
      : undefined;
    const result = new Map<string, StatusKind>();
    for (const id of ids) {
      const status = resolveUpstreamStatus({
        health: health?.statuses[id]?.status,
        verdict: verdicts?.get(id),
      });
      if (status) result.set(id, status);
    }
    return result;
  }, [ids, health, issues]);
}
