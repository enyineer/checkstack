import React from "react";
import { Link } from "react-router";
import {
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  CatalogApi,
  SystemRailSectionsSlot,
  catalogRoutes,
} from "@checkstack/catalog-common";
import { DependencyApi } from "@checkstack/dependency-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  TriageApi,
  sinceFromGroups,
  verdictsFromGroups,
} from "@checkstack/triage-common";
import {
  QueryErrorState, StatusRow, standaloneLinkClass, statusMetaText } from "@checkstack/ui";
import { resolveUpstreamStatus } from "./upstreamStatus.logic";

type Props = SlotContext<typeof SystemRailSectionsSlot>;

/**
 * Right-rail "Depends on" list of the system hub: the systems this one
 * depends on (upstream), each with its status glyph and, when it is not up, the
 * status word as right-aligned meta, linking to its hub. Statuses come from ONE
 * bulk read for all upstream systems. Same gate and query as the Dependencies
 * tab; renders nothing without access or upstream edges.
 */
export const DependsOnRailSection: React.FC<Props> = ({ system }) => {
  const depClient = usePluginClient(DependencyApi);
  const catalogClient = usePluginClient(CatalogApi);
  // Gate derived from the procedure this section reads.
  const depsRead = depClient.listSystemDependencies.useGatedQuery({
    systemId: system.id,
    direction: "both",
  });
  const allowed = depsRead.allowed;
  const upstream = (readyData(depsRead)?.dependencies ?? []).filter(
    (dep) => dep.sourceSystemId === system.id,
  );
  // Enrichment only (names, status glyphs): each falls back to a neutral
  // value ("Unknown system", no status), never to "healthy".
  const systemsData = readyData(
    catalogClient.listSystems.useGatedQuery(
      {},
      { enabled: allowed && upstream.length > 0 },
    ),
  );
  const healthClient = usePluginClient(HealthCheckApi);
  const upstreamIds = [...new Set(upstream.map((dep) => dep.targetSystemId))];
  const healthData = readyData(
    healthClient.getBulkSystemHealthStatus.useGatedQuery(
      { systemIds: upstreamIds },
      { enabled: allowed && upstreamIds.length > 0 },
    ),
  );

  // The triage verdict (open major incidents, breaching SLOs, ...), batched
  // for all upstream systems: the same status the Systems list shows.
  const triageClient = usePluginClient(TriageApi);
  const globalScope = useGlobalScopeOptional();
  const issuesData = readyData(
    triageClient.getIssues.useGatedQuery(
      {
        systemIds: upstreamIds,
        environmentId: globalScope?.environmentId ?? null,
        includeAcknowledged: true,
        includeSnoozed: true,
      },
      { enabled: allowed && upstreamIds.length > 0 },
    ),
  );
  const verdicts = issuesData
    ? verdictsFromGroups({ groups: issuesData.groups })
    : undefined;
  // How long each upstream has been in its status: triage's oldest issue start.
  const sinceBySystem = issuesData
    ? sinceFromGroups({ groups: issuesData.groups })
    : undefined;
  const now = new Date();

  if (depsRead.state === "error") {
    return (
      <QueryErrorState compact error={depsRead.error} resource="the dependencies" onRetry={() => void depsRead.refetch()} />
    );
  }
  if (depsRead.state !== "ready" || upstream.length === 0) return null;
  const names = new Map(
    (systemsData?.systems ?? []).map((item) => [item.id, item.name]),
  );

  return (
    <ul className="space-y-1.5" data-testid="system-rail-depends-on">
      {upstream.map((dep) => {
        const name = names.get(dep.targetSystemId) ?? "Unknown system";
        const health = healthData?.statuses[dep.targetSystemId];
        const status = resolveUpstreamStatus({
          health: health?.status,
          verdict: verdicts?.get(dep.targetSystemId),
        });
        return (
          <StatusRow
            key={dep.id}
            status={status}
            title={name}
            label={
              <Link
                to={resolveRoute(catalogRoutes.routes.systemDetail, {
                  systemId: dep.targetSystemId,
                })}
                className={standaloneLinkClass}
              >
                {name}
              </Link>
            }
            meta={
              status
                ? statusMetaText({
                    status,
                    since: sinceBySystem?.get(dep.targetSystemId),
                    now,
                  })
                : undefined
            }
          />
        );
      })}
    </ul>
  );
};
