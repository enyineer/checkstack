import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  type GatedRead,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { resolveRoute, loadErrorText } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import { MaintenanceApi, maintenanceRoutes } from "@checkstack/maintenance-common";
import { ProblemsApi } from "@checkstack/problems-common";
import { useHomeScopeSystemIds } from "@checkstack/triage-common";
import {
  SectionCard,
  SectionCardAction,
  SectionCardBlock,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
  cn,
  NoValue,
} from "@checkstack/ui";
import { SloApi, sloRoutes } from "@checkstack/slo-common";
import {
  MAINTENANCE_LOOKAHEAD_DAYS,
  RECURRING_MIN_OPENS,
  RECURRING_WINDOW_DAYS,
  burnWords,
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
  slower: { Icon: ArrowDown, label: "Burning budget slower than allowed", className: "text-status-up-text" },
  steady: { Icon: ArrowRight, label: "Burning budget at the allowed pace", className: "text-muted-foreground" },
};

/** "Could not load X. Retry" on one line. */
const LoadError: React.FC<{ what: string; onRetry: () => void }> = ({ what, onRetry }) => (
  <SectionCardMessage
    kind="error"
    action={<SectionCardAction onClick={onRetry}>Retry</SectionCardAction>}
  >
    {loadErrorText({ thing: what })}
  </SectionCardMessage>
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
  setCollapsed,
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
      <SectionCard title={TITLE}>
        <LoadError what="the reliability" onRetry={() => void scope.refetch()} />
      </SectionCard>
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

  const summary = reliabilitySummary({
    atRisk: sloView?.atRisk ?? 0,
    sloTotal: sloView?.total ?? 0,
    recurring: recurringTotal,
    maintenance: nextWindows.length,
  });

  return (
    <SectionCard
      title={TITLE}
      data-testid="home-reliability"
      collapsible
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
      summary={summary || (showCreate ? "No SLOs yet" : loadErrorText({ thing: "some parts" }))}
      meta={summary || undefined}
    >
      {slos.state === "error" && (
        <LoadError what="the SLOs" onRetry={() => void slos.refetch()} />
      )}
      {sloView && sloView.total > 0 && (
        <SectionCardBlock heading="SLOs by error budget left">
          <SectionCardList>
            {sloView.rows.map((row) => {
              const burn = row.direction ? BURN[row.direction] : undefined;
              return (
                <SectionCardRow
                  key={row.objectiveId}
                  to={resolveRoute(sloRoutes.routes.detail, { sloId: row.objectiveId })}
                  title={row.systemName}
                  secondary={row.targetText}
                  trailing={
                    <span className="flex items-center gap-2 sm:gap-3">
                      <span
                        role="img"
                        aria-label={
                          row.remainingPercent === null
                            ? "No data yet"
                            : `${Math.round(row.remainingPercent)}% of the error budget left`
                        }
                        className={cn(
                          "h-1.5 w-14 shrink-0 overflow-hidden rounded-sm bg-inset sm:w-24",
                          // An used-up budget must not read as a pale "fine" track.
                          row.remainingPercent !== null &&
                            row.remainingPercent <= 0 &&
                            "bg-transparent ring-1 ring-status-down",
                        )}
                      >
                        <span
                          className={cn("block h-full rounded-sm", BAR_CLASS[row.kind])}
                          style={{ width: `${row.remainingPercent ?? 0}%` }}
                        />
                      </span>
                      <span className="w-9 text-right">
                        {row.remainingPercent === null ? <NoValue /> : `${Math.round(row.remainingPercent)}%`}
                      </span>
                      <span
                        className={cn(
                          "flex w-24 items-center justify-end gap-1 whitespace-nowrap text-xs sm:w-28",
                          burn?.className ?? "text-muted-foreground",
                        )}
                        title={burn?.label}
                      >
                        {burn && <burn.Icon aria-hidden className="size-3.5 shrink-0" />}
                        {burnWords({ direction: row.direction, burnRateText: row.burnRateText })}
                      </span>
                    </span>
                  }
                />
              );
            })}
          </SectionCardList>
          {sloView.more > 0 && (
            <SectionCardMessage
              action={
                <SectionCardAction to={resolveRoute(sloRoutes.routes.overview)}>
                  View all
                </SectionCardAction>
              }
            >
              {sloView.more} more
            </SectionCardMessage>
          )}
        </SectionCardBlock>
      )}
      {showCreate && (
        <SectionCardMessage
          action={
            <SectionCardAction to={resolveRoute(sloRoutes.routes.create)}>
              Create SLO
            </SectionCardAction>
          }
        >
          No SLOs on your systems yet
        </SectionCardMessage>
      )}
      {recurring.state === "error" && (
        <LoadError what="the recurring problems" onRetry={() => void recurring.refetch()} />
      )}
      {recurringItems.length > 0 && (
        <SectionCardBlock heading="Recurring">
          <SectionCardList>
            {recurringItems.map((item) => (
              <SectionCardRow
                key={item.key}
                to={item.href}
                title={recurringText({ item })}
              />
            ))}
          </SectionCardList>
        </SectionCardBlock>
      )}
      {maintenance.state === "error" && (
        <LoadError what="the maintenance" onRetry={() => void maintenance.refetch()} />
      )}
      {nextWindows.length > 0 && (
        <SectionCardBlock heading="Next maintenance">
          <SectionCardList>
            {nextWindows.map((window) => (
              <SectionCardRow
                key={window.id}
                to={resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId: window.id })}
                title={window.title}
                trailing={window.whenText}
              />
            ))}
          </SectionCardList>
        </SectionCardBlock>
      )}
    </SectionCard>
  );
};
