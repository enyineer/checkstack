import React, { useMemo } from "react";
import { Link } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { STATUS_WORD, resolveRoute, type StatusKind } from "@checkstack/common";
import {
  CatalogApi,
  catalogRoutes,
  type System,
} from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthStatusToKind,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import {
  DependencyApi,
  type Dependency,
} from "@checkstack/dependency-common";
import {
  cn,
  CollapsibleDetailCard,
  DetailCard,
  LoadingSpinner,
  QueryErrorState,
  standaloneLinkClass,
  StatusGlyph,
} from "@checkstack/ui";
import { ArrowUpRight, ArrowDownLeft, Network } from "lucide-react";
import { ImpactChip } from "./ImpactChip";
import type { DependencyDirection } from "../utils/impact.logic";
import { usedForText, whichChecksText } from "./dependencyEditor.logic";

type Props = { system: System };

/** One neighbor system in a given direction, with the edge that links it. */
interface NeighborRow {
  systemId: string;
  dependency: Dependency;
}

/** Status kind of the neighbor's own health (no data while unknown / loading). */
function neighborStatusKind(status: SystemHealthStatus | undefined): StatusKind {
  return status ? healthStatusToKind({ status }) : "nodata";
}

/** A single neighbor row: health dot, linked name, scope, impact chip. */
function DependencyRow({
  row,
  name,
  systemName,
  direction,
  healthStatus,
}: {
  row: NeighborRow;
  name: string;
  systemName: string;
  direction: DependencyDirection;
  healthStatus: SystemHealthStatus | undefined;
}): React.ReactNode {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md px-2 py-1.5 transition-colors hover:bg-surface-inset">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2">
        <StatusGlyph
          status={neighborStatusKind(healthStatus)}
          label={STATUS_WORD[neighborStatusKind(healthStatus)]}
        />
        <Link
          to={resolveRoute(catalogRoutes.routes.systemDetail, {
            systemId: row.systemId,
          })}
          className={cn("truncate text-sm font-medium", standaloneLinkClass)}
        >
          {name}
        </Link>
        <span className="text-xs text-muted-foreground">
          {[
            usedForText({ label: row.dependency.label }),
            whichChecksText({ count: row.dependency.healthCheckRules?.length ?? 0 }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <ImpactChip
        impactType={row.dependency.impactType}
        direction={direction}
        systemName={systemName}
        neighborName={name}
      />
    </div>
  );
}

/**
 * Read-only up/downstream dependency panel for a system's detail page.
 *
 * Visible to anyone allowed to read this system's dependencies: holders of the
 * global dependency-map rule OR users who can MANAGE this system (a team grant
 * on the `catalog.system`), mirroring how map edge editing is gated. Lists what
 * the system depends on (upstream) and what depends on it (downstream), each
 * neighbor linking to its own detail page with a live health dot.
 */
export const SystemDependenciesPanel: React.FC<Props> = ({
  system,
}) => {
  const systemId = system?.id ?? "";
  const depClient = usePluginClient(DependencyApi);
  const catalogClient = usePluginClient(CatalogApi);
  const healthClient = usePluginClient(HealthCheckApi);

  // Gate: derived from the procedure this panel reads (same verdict the tab
  // badge uses), not from the unrelated map rule.
  const depsRead = depClient.listSystemDependencies.useGatedQuery(
    { systemId, direction: "both" },
    { enabled: Boolean(systemId) },
  );
  const depsData = readyData(depsRead);
  const allowed = Boolean(systemId) && depsRead.allowed;

  // Neighbor names only: a missing list shows "Unknown system".
  const systemsData = readyData(
    catalogClient.listSystems.useGatedQuery({}, { enabled: allowed }),
  );

  const nameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of systemsData?.systems ?? []) map.set(s.id, s.name);
    return map;
  }, [systemsData]);

  // Split the both-directions edge list into upstream and downstream neighbors.
  const { upstream, downstream, neighborIds } = useMemo(() => {
    const up: NeighborRow[] = [];
    const down: NeighborRow[] = [];
    for (const dep of depsData?.dependencies ?? []) {
      if (dep.sourceSystemId === systemId) {
        up.push({ systemId: dep.targetSystemId, dependency: dep });
      } else if (dep.targetSystemId === systemId) {
        down.push({ systemId: dep.sourceSystemId, dependency: dep });
      }
    }
    const ids = [...new Set([...up, ...down].map((r) => r.systemId))];
    return { upstream: up, downstream: down, neighborIds: ids };
  }, [depsData, systemId]);

  // Live dots only: without a ready status a neighbor shows "no data" (never
  // "healthy").
  const healthData = readyData(
    healthClient.getBulkSystemHealthStatus.useGatedQuery(
      { systemIds: neighborIds },
      { enabled: allowed && neighborIds.length > 0 },
    ),
  );
  const healthStatuses = healthData?.statuses ?? {};

  // A caller who may not read the edges sees no panel at all.
  if (depsRead.state === "denied" || depsRead.state === "idle") return null;

  if (depsRead.state === "loading") {
    return (
      <DetailCard className="flex items-center justify-center px-3 py-2">
        <LoadingSpinner />
      </DetailCard>
    );
  }

  // A failed read is not "no recorded dependencies".
  if (depsRead.state === "error") {
    return (
      <QueryErrorState
        error={depsRead.error}
        resource="dependencies"
        onRetry={() => void depsRead.refetch()}
      />
    );
  }

  const hasAny = upstream.length > 0 || downstream.length > 0;
  const total = upstream.length + downstream.length;

  // Collapsed by default: the card shows just its header + a count, and the
  // up/downstream lists expand on demand so the overview column stays compact.
  // The shared CollapsibleDetailCard owns the header/toggle/chevron so this card
  // stays visually identical to the other collapsible overview cards.
  return (
    <CollapsibleDetailCard
      icon={Network}
      title="Dependencies"
      count={hasAny ? total : undefined}
      collapsible={hasAny}
      bodyClassName="space-y-3 px-[var(--d-pad)] pb-[var(--d-pad)]"
    >
      {hasAny ? (
        <>
          {upstream.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ArrowUpRight className="h-3.5 w-3.5" />
                Depends on
              </div>
              <div className="mt-1 divide-y divide-border/50">
                {upstream.map((row) => (
                  <DependencyRow
                    key={row.dependency.id}
                    row={row}
                    name={nameMap.get(row.systemId) ?? "Unknown system"}
                    systemName={system.name}
                    direction="depends-on"
                    healthStatus={healthStatuses[row.systemId]?.status}
                  />
                ))}
              </div>
            </div>
          )}

          {downstream.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ArrowDownLeft className="h-3.5 w-3.5" />
                Used by
              </div>
              <div className="mt-1 divide-y divide-border/50">
                {downstream.map((row) => (
                  <DependencyRow
                    key={row.dependency.id}
                    row={row}
                    name={nameMap.get(row.systemId) ?? "Unknown system"}
                    systemName={system.name}
                    direction="depended-on-by"
                    healthStatus={healthStatuses[row.systemId]?.status}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          This system has no recorded dependencies.
        </p>
      )}
    </CollapsibleDetailCard>
  );
};
