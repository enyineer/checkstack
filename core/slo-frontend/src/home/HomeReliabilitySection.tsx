import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  type GatedRead,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import { MaintenanceApi, maintenanceRoutes } from "@checkstack/maintenance-common";
import { ProblemsApi } from "@checkstack/problems-common";
import { useHomeScopeSystemIds } from "@checkstack/triage-common";
import { Button, CollapsedSectionRow, cn } from "@checkstack/ui";
import { SloApi, sloRoutes } from "@checkstack/slo-common";
import {
  MAINTENANCE_LOOKAHEAD_DAYS,
  RECURRING_MIN_OPENS,
  RECURRING_WINDOW_DAYS,
  nextMaintenance,
  rankHomeSlos,
  recurringText,
  reliabilitySummary,
  topRecurring,
  type BurnDirection,
  type HomeSloRow,
} from "./reliability.logic";

const TITLE = "Reliability";

const BAR_CLASS: Record<HomeSloRow["kind"], string> = {
  up: "bg-status-ok",
  degraded: "bg-status-warn",
  down: "bg-status-down",
  nodata: "bg-muted-foreground",
  // These kinds never reach an SLO row; neutral fallbacks.
  maintenance: "bg-muted-foreground",
  paused: "bg-muted-foreground",
};

const BURN: Record<BurnDirection, { Icon: typeof ArrowUp; label: string; className: string }> = {
  faster: { Icon: ArrowUp, label: "Burning budget faster than allowed", className: "text-status-down-text" },
  slower: { Icon: ArrowDown, label: "Burning budget slower than allowed", className: "text-status-ok" },
  steady: { Icon: ArrowRight, label: "Burning budget at the allowed pace", className: "text-muted-foreground" },
};

/** "Couldn't load X · Retry" on one line. */
const LoadError: React.FC<{ what: string; onRetry: () => void }> = ({ what, onRetry }) => (
  <div role="alert" className="flex items-center gap-2 text-sm text-muted-foreground">
    <span>{`Couldn't load ${what}`}</span>
    <span aria-hidden>·</span>
    <Button variant="link" size="sm" onClick={onRetry}>
      Retry
    </Button>
  </div>
);

/** One part is "shown" when it has content or an error to report. */
const speaks = (read: GatedRead<unknown>): boolean =>
  read.state === "ready" || read.state === "error";

/**
 * Home's "Reliability" section (lower band): SLOs of the systems in view by
 * remaining error budget, problems that keep coming back, and the next
 * maintenance windows. Four reads, one per part, all keyed on the shared
 * scope read: the scope's system ids, SLOs, recurring problems and
 * maintenance windows (plus the system names). A part the caller may not read
 * is left out; a failed part says "Couldn't load" with a Retry; nothing is
 * rendered while loading or when no part has anything to say.
 */
export const HomeReliabilitySection: React.FC<HomeSectionContext> = ({
  collapsed,
  expand,
}) => {
  const sloClient = usePluginClient(SloApi);
  const problemsClient = usePluginClient(ProblemsApi);
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const [mountedAt] = useState(() => new Date());

  const scope = useHomeScopeSystemIds();
  const systemIds = scope.state === "ready" ? scope.data : undefined;
  const hasSystems = systemIds !== undefined && systemIds.length > 0;

  const slos = sloClient.listObjectives.useGatedQuery(
    { systemIds },
    { enabled: hasSystems },
  );
  const systems = catalogClient.listSystems.useGatedQuery({}, { enabled: hasSystems });
  const recurring = problemsClient.listRecurringProblems.useGatedQuery(
    { systemIds, days: RECURRING_WINDOW_DAYS, minOpens: RECURRING_MIN_OPENS },
    { enabled: hasSystems },
  );
  const windowTo = useMemo(
    () => new Date(mountedAt.getTime() + MAINTENANCE_LOOKAHEAD_DAYS * 86_400_000),
    [mountedAt],
  );
  const maintenance = maintenanceClient.getMaintenanceWindowsForRange.useGatedQuery(
    { systemIds: systemIds ?? [], from: mountedAt, to: windowTo },
    { enabled: hasSystems },
  );
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    SloApi.contract.createObjective,
  );

  const systemNames = useMemo(
    () => new Map((readyData(systems)?.systems ?? []).map((s) => [s.id, s.name])),
    [systems],
  );
  const sloView = useMemo(
    () =>
      slos.state === "ready"
        ? rankHomeSlos({ objectives: slos.data.objectives, systemNames })
        : undefined,
    [slos, systemNames],
  );
  const recurringItems = useMemo(
    () => (recurring.state === "ready" ? topRecurring({ items: recurring.data.items }) : []),
    [recurring],
  );
  const recurringTotal = recurring.state === "ready" ? recurring.data.items.length : 0;
  const nextWindows = useMemo(
    () =>
      maintenance.state === "ready"
        ? nextMaintenance({
            windows: Object.values(maintenance.data.maintenances).flat(),
            now: mountedAt,
          })
        : [],
    [maintenance, mountedAt],
  );

  // The scope itself failed: nothing below can be trusted or asked.
  if (scope.state === "error") {
    return (
      <div className="rounded-md border border-border bg-card px-3.5 py-2">
        <LoadError what={TITLE} onRetry={() => void scope.refetch()} />
      </div>
    );
  }
  // Denied, loading, or no systems in view: nothing to report on.
  if (!hasSystems) return null;

  const noSlos = sloView !== undefined && sloView.total === 0;
  const showCreate = noSlos && canCreate;
  const parts = [slos, recurring, maintenance];
  const anythingToSay =
    (sloView?.total ?? 0) > 0 ||
    recurringTotal > 0 ||
    nextWindows.length > 0 ||
    showCreate ||
    parts.some((read) => read.state === "error");
  if (!parts.some((read) => speaks(read)) || !anythingToSay) return null;

  if (collapsed) {
    const summary = reliabilitySummary({
      atRisk: sloView?.atRisk ?? 0,
      sloTotal: sloView?.total ?? 0,
      recurring: recurringTotal,
      maintenance: nextWindows.length,
    });
    return (
      <CollapsedSectionRow
        title={TITLE}
        summary={summary || (showCreate ? "No SLOs yet" : "Some parts could not load")}
        onExpand={expand}
      />
    );
  }

  return (
    <section
      aria-labelledby="home-reliability-title"
      data-testid="home-reliability"
      className="rounded-lg border border-border bg-card"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 id="home-reliability-title" className="text-sm font-semibold text-foreground">
          {TITLE}
        </h2>
        <span className="text-xs text-muted-foreground">
          {`SLOs now, recurring problems over ${RECURRING_WINDOW_DAYS}d`}
        </span>
      </header>
      <div className="divide-y divide-border">
        {slos.state === "error" && (
          <div className="px-4 py-2.5">
            <LoadError what="SLOs" onRetry={() => void slos.refetch()} />
          </div>
        )}
        {sloView && sloView.total > 0 && (
          <div className="px-4 py-2.5">
            <h3 className="text-xs font-medium text-muted-foreground">SLOs by error budget left</h3>
            <ul className="mt-1.5 space-y-1.5">
              {sloView.rows.map((row) => {
                const burn = row.direction ? BURN[row.direction] : undefined;
                return (
                  <li key={row.objectiveId}>
                    <Link
                      to={resolveRoute(sloRoutes.routes.detail, { sloId: row.objectiveId })}
                      className="flex min-w-0 items-center gap-3 text-sm text-foreground no-underline hover:underline"
                    >
                      <span className="min-w-0 flex-1 truncate">{row.systemName}</span>
                      <span
                        role="img"
                        aria-label={
                          row.remainingPercent === null
                            ? "No data yet"
                            : `${Math.round(row.remainingPercent)}% of the error budget left`
                        }
                        className="h-1.5 w-24 shrink-0 overflow-hidden rounded-sm bg-status-ok/15"
                      >
                        <span
                          className={cn("block h-full rounded-sm", BAR_CLASS[row.kind])}
                          style={{ width: `${row.remainingPercent ?? 0}%` }}
                        />
                      </span>
                      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                        {row.remainingPercent === null ? "-" : `${Math.round(row.remainingPercent)}%`}
                      </span>
                      <span
                        className={cn("flex w-14 shrink-0 items-center gap-0.5 text-xs tabular-nums", burn?.className)}
                        title={burn?.label}
                      >
                        {burn && <burn.Icon aria-label={burn.label} role="img" className="size-3.5" />}
                        {row.burnRateText}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {sloView.more > 0 && (
              <Link
                to={resolveRoute(sloRoutes.routes.overview)}
                className="mt-1.5 inline-block text-xs text-muted-foreground hover:text-foreground"
              >
                {sloView.more} more
              </Link>
            )}
          </div>
        )}
        {showCreate && (
          <div className="flex items-center gap-2 px-4 py-2.5 text-sm text-muted-foreground">
            <span>No SLOs on your systems yet</span>
            <span aria-hidden>·</span>
            <Link
              to={resolveRoute(sloRoutes.routes.create)}
              className="text-link hover:underline"
            >
              Create SLO
            </Link>
          </div>
        )}
        {recurring.state === "error" && (
          <div className="px-4 py-2.5">
            <LoadError what="recurring problems" onRetry={() => void recurring.refetch()} />
          </div>
        )}
        {recurringItems.length > 0 && (
          <div className="px-4 py-2.5">
            <h3 className="text-xs font-medium text-muted-foreground">Recurring</h3>
            <ul className="mt-1.5 space-y-1">
              {recurringItems.map((item) => (
                <li key={item.key}>
                  <Link
                    to={item.href}
                    className="block truncate text-sm text-foreground no-underline hover:underline"
                  >
                    {recurringText({ item })}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {maintenance.state === "error" && (
          <div className="px-4 py-2.5">
            <LoadError what="maintenance" onRetry={() => void maintenance.refetch()} />
          </div>
        )}
        {nextWindows.length > 0 && (
          <div className="px-4 py-2.5">
            <h3 className="text-xs font-medium text-muted-foreground">Next maintenance</h3>
            <ul className="mt-1.5 space-y-1">
              {nextWindows.map((window) => (
                <li key={window.id}>
                  <Link
                    to={resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId: window.id })}
                    className="flex min-w-0 items-center gap-2 text-sm text-foreground no-underline hover:underline"
                  >
                    <span className="min-w-0 flex-1 truncate">{window.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{window.whenText}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
};
