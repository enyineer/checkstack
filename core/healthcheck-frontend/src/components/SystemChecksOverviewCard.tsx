import React, { useEffect, useMemo } from "react";
import { Link } from "react-router";
import { readyData, usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemOverviewCardsSlot } from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import {
  HeartbeatAxis,
  HeartbeatStrip,
  QueryErrorState,
  StatusGlyph,
  useNow,
} from "@checkstack/ui";
import { overviewCheckRows } from "../system-hub.logic";
import {
  buildHeartbeatBuckets,
  formatUptime,
  HEARTBEAT_BUCKETS,
} from "../system-heartbeat.logic";

type Props = SlotContext<typeof SystemOverviewCardsSlot>;

type HealthCheckClient = ReturnType<typeof usePluginClient<typeof HealthCheckApi>>;
type HeartbeatsData = Awaited<
  ReturnType<HealthCheckClient["getSystemCheckHeartbeats"]["call"]>
>;
type MaintenanceWindowsData = Awaited<
  ReturnType<
    ReturnType<
      typeof usePluginClient<typeof MaintenanceApi>
    >["getMaintenanceWindowsForRange"]["call"]
  >
>;

const MAX_ROWS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_TICK_MS = 60_000;

/** The mockup's axis under the strips: -24h, -18h, -12h, -6h, now. */
const AXIS_TICKS = [
  { at: 0, label: "−24h" },
  { at: 0.25, label: "−18h" },
  { at: 0.5, label: "−12h" },
  { at: 0.75, label: "−6h" },
  { at: 1, label: "now" },
];

/**
 * Glyph, mono name, strip, uptime: one grid so the columns line up. In a card
 * narrower than `@xl` (a phone, or a desktop with the Assistant panel open) the
 * strip drops under the name and uptime instead of being squeezed to nothing.
 */
const ROW_GRID =
  "grid grid-cols-[16px_minmax(0,1fr)_3.5rem] items-end gap-x-2.5 @xl:grid-cols-[16px_minmax(0,14rem)_minmax(0,1fr)_3.5rem]";
const STRIP_CELL = "col-span-3 row-start-2 min-w-0 @xl:col-span-1 @xl:col-start-3 @xl:row-start-1";
const UPTIME_CELL = "col-start-3 row-start-1 @xl:col-start-4";

/**
 * Overview card of the system hub: "Health checks - last 24 hours", one row per
 * check (worst first) with a 96-tick heartbeat strip and its uptime, and one
 * shared time axis. The strips come from ONE per-system read
 * (`getSystemCheckHeartbeats`), never one request per row; maintenance windows
 * (one read) hatch the ticks they cover. Renders nothing for a system without
 * checks.
 */
export const SystemChecksOverviewCard: React.FC<Props> = ({
  system,
  environmentId,
  tabHref,
  onLoadingChange,
}) => {
  const client = usePluginClient(HealthCheckApi);
  const maintenanceClient = usePluginClient(MaintenanceApi);

  const nowMs = useNow({ intervalMs: WINDOW_TICK_MS }).getTime();
  const { windowStart, windowEnd } = useMemo(() => {
    const end = Math.floor(nowMs / WINDOW_TICK_MS) * WINDOW_TICK_MS;
    return { windowStart: new Date(end - DAY_MS), windowEnd: new Date(end) };
  }, [nowMs]);

  const overview = client.getSystemHealthOverview.useGatedQuery({
    systemId: system.id,
  });
  const heartbeats = client.getSystemCheckHeartbeats.useGatedQuery(
    {
      systemId: system.id,
      startDate: windowStart,
      endDate: windowEnd,
      buckets: HEARTBEAT_BUCKETS,
      environmentId: environmentId ?? undefined,
    },
    // Keep the strips on screen while the sliding window refetches.
    { placeholderData: (previous: HeartbeatsData | undefined) => previous },
  );
  // Gated on the call itself (a parent-record read: the global rule or a team
  // grant on a system), so a caller the backend would refuse never asks.
  const windows = maintenanceClient.getMaintenanceWindowsForRange.useGatedQuery(
    { systemIds: [system.id], from: windowStart, to: windowEnd },
    { placeholderData: (previous: MaintenanceWindowsData | undefined) => previous },
  );

  const isLoading = overview.state === "loading" || heartbeats.state === "loading";
  useEffect(() => {
    onLoadingChange("healthcheck.checks-card", isLoading);
  }, [isLoading, onLoadingChange]);

  // `readyData`: maintenance only hatches ticks; strips render without it.
  const windowsData = readyData(windows);
  const maintenance = useMemo(
    () =>
      (windowsData?.maintenances[system.id] ?? []).map((window) => ({
        startAt: window.startAt,
        endAt: window.endAt,
      })),
    [windowsData, system.id],
  );

  const checks = readyData(overview)?.checks;
  const heartbeatsData = readyData(heartbeats);
  const { rows, hidden } = useMemo(
    () => overviewCheckRows({ checks: checks ?? [], limit: MAX_ROWS }),
    [checks],
  );
  const strips = useMemo(
    () =>
      new Map(
        rows.map((row) => {
          const stats = heartbeatsData?.checks[row.id];
          return [
            row.id,
            {
              buckets: buildHeartbeatBuckets({
                stats,
                start: windowStart,
                end: windowEnd,
                maintenance,
              }),
              uptime: formatUptime({ stats }),
            },
          ] as const;
        }),
      ),
    [rows, heartbeatsData, windowStart, windowEnd, maintenance],
  );

  // A failed read is shown as an error, never as a system without checks or
  // as empty strips.
  const failed =
    overview.state === "error"
      ? overview
      : heartbeats.state === "error"
        ? heartbeats
        : undefined;
  if (failed?.state === "error") {
    return (
      <section
        className="rounded-lg border border-border bg-card px-4 py-3"
        data-testid="system-checks-card"
      >
        <QueryErrorState
          error={failed.error}
          onRetry={() => void failed.refetch()}
          resource="health checks"
        />
      </section>
    );
  }

  if (!checks || checks.length === 0) return null;

  return (
    <section
      className="@container rounded-lg border border-border bg-card px-4 py-3"
      data-testid="system-checks-card"
    >
      <header className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          Health checks · last 24 hours
        </h3>
        <Link to={tabHref} className="text-sm text-link hover:underline">
          Health checks tab
        </Link>
      </header>
      <ul>
        {rows.map((row) => {
          const strip = strips.get(row.id);
          return (
            <li key={row.id} className={`${ROW_GRID} py-1`}>
              <span className="mb-1 flex" aria-hidden="true">
                <StatusGlyph status={row.status} />
              </span>
              <Link
                to={resolveRoute(healthcheckRoutes.routes.historyDetail, {
                  systemId: system.id,
                  configId: row.id,
                })}
                title={row.name}
                className="truncate font-mono text-sm text-foreground no-underline hover:underline"
              >
                {row.name}
              </Link>
              <div className={STRIP_CELL}>
                <HeartbeatStrip
                  buckets={strip?.buckets ?? []}
                  ariaLabel={`${row.name}, last 24 hours`}
                />
              </div>
              <span
                className={`numeric text-right font-mono text-sm text-foreground ${UPTIME_CELL}`}
              >
                {strip?.uptime ?? "n/a"}
              </span>
            </li>
          );
        })}
      </ul>
      <div className={`mt-1 ${ROW_GRID}`}>
        <span className="col-span-3 min-w-0 @xl:col-span-1 @xl:col-start-3">
          <HeartbeatAxis ticks={AXIS_TICKS} className="mt-0" />
        </span>
      </div>
      {hidden > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">{hidden} more</p>
      )}
    </section>
  );
};
