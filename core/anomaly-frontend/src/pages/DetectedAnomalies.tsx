import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  AnomalyApi,
  anomalyStateToKind,
  parseFieldPath,
  type AnomalyCounts,
  type AnomalyDto,
} from "@checkstack/anomaly-common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import {
  Button,
  DataTable,
  formatDateTime,
  EmptyState,
  Skeleton,
  StatusGlyph,
  QueryBoundary,
  type DataTableColumn,
} from "@checkstack/ui";
import {
  DETECTED_VIEWS,
  anomalyPageInput,
  anomalyStateWord,
  describeDeviation,
  describeDeviationDetail,
  emptyDescription,
  detectedViewCount,
  type DetectedView,
} from "./anomaliesPage.logic";

/** Suppress / unsuppress control for one row, gated on the contract. */
const SuppressAction: React.FC<{ anomaly: AnomalyDto }> = ({ anomaly }) => {
  const client = usePluginClient(AnomalyApi);
  const gateInput = { systemId: anomaly.systemId };
  const suppress = client.suppressAnomaly.useGatedMutation({
    toast: { fail: "Failed to suppress anomaly" },
    gateInput,
  });
  const unsuppress = client.unsuppressAnomaly.useGatedMutation({
    toast: { fail: "Failed to unsuppress anomaly" },
    gateInput,
  });

  if (anomaly.suppressedAt !== null && anomaly.state !== "recovered") {
    if (!unsuppress.allowed) return <></>;
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={unsuppress.isPending}
        onClick={() =>
          unsuppress.mutate({
            systemId: anomaly.systemId,
            anomalyId: anomaly.id,
          })
        }
      >
        Unsuppress
      </Button>
    );
  }
  // Only confirmed rows can be suppressed (the backend refuses the rest).
  if (anomaly.state !== "anomaly" || !suppress.allowed) return <></>;
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={suppress.isPending}
      onClick={() =>
        suppress.mutate({ systemId: anomaly.systemId, anomalyId: anomaly.id })
      }
    >
      Suppress
    </Button>
  );
};

interface DetectedAnomaliesProps {
  view: DetectedView;
  onViewChange: (view: DetectedView) => void;
  systemId: string | undefined;
  environmentId: string | undefined;
  range: { start: Date; end: Date };
  counts: AnomalyCounts | undefined;
  systemNames: ReadonlyMap<string, string>;
  checkNames: ReadonlyMap<string, string>;
  environmentNames: ReadonlyMap<string, string>;
}

/**
 * The Detected tab: one keyset-paged table of anomalies with an Open /
 * Suppressed / History switch. History follows the top bar's time range.
 */
export const DetectedAnomalies: React.FC<DetectedAnomaliesProps> = ({
  view,
  onViewChange,
  systemId,
  environmentId,
  range,
  counts,
  systemNames,
  checkNames,
  environmentNames,
}) => {
  const client = usePluginClient(AnomalyApi);
  // Cursor stack: the last entry is the page being shown; empty = first page.
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  // A filter change starts again from the first page.
  const filterKey = `${view}|${systemId ?? ""}|${environmentId ?? ""}`;
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (lastFilterKey !== filterKey) {
    setLastFilterKey(filterKey);
    setCursors([]);
  }

  const input = useMemo(
    () =>
      anomalyPageInput({ view, systemId, environmentId, range, cursor }),
    [view, systemId, environmentId, range, cursor],
  );
  const pageQuery = client.listAnomaliesPage.useGatedQuery(input);
  // Paging controls only: the table body reads the page through QueryBoundary.
  const nextCursor = readyData(pageQuery)?.nextCursor ?? null;

  /** Everything a row shows, resolved once so table and card agree. */
  const rowView = (anomaly: AnomalyDto) => {
    const field = parseFieldPath(anomaly.fieldPath);
    const environmentName = anomaly.environmentId
      ? environmentNames.get(anomaly.environmentId)
      : undefined;
    return {
      kind: anomalyStateToKind({ state: anomaly.state }),
      systemName: systemNames.get(anomaly.systemId) ?? "Unknown system",
      environmentName,
      checkName: checkNames.get(anomaly.configurationId) ?? "Health check",
      measurement: `${field.label}${field.source ? ` · ${field.source}` : ""}${
        anomaly.kind === "drift" ? " · changed" : ""
      }`,
      deviation: describeDeviation({ anomaly, fieldPath: anomaly.fieldPath }),
      deviationDetail: describeDeviationDetail({ anomaly }),
      started: formatDistanceToNow(new Date(anomaly.startedAt), {
        addSuffix: true,
      }),
    };
  };

  const columns: DataTableColumn<AnomalyDto>[] = [
    {
      id: "state",
      header: "State",
      cell: (anomaly) => (
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <StatusGlyph status={rowView(anomaly).kind} />
          {anomalyStateWord({ anomaly })}
        </span>
      ),
    },
    {
      id: "system",
      header: "System",
      cell: (anomaly) => {
        const row = rowView(anomaly);
        return (
          <>
            <Link
              to={resolveRoute(catalogRoutes.routes.systemDetail, {
                systemId: anomaly.systemId,
              })}
              className="text-link hover:underline"
            >
              {row.systemName}
            </Link>
            {row.environmentName && (
              <span className="ml-2 text-xs text-muted-foreground">
                {row.environmentName}
              </span>
            )}
          </>
        );
      },
    },
    {
      id: "measurement",
      header: "Health check and measurement",
      cell: (anomaly) => {
        const row = rowView(anomaly);
        return (
          <>
            <div className="text-foreground">{row.checkName}</div>
            <div className="text-xs text-muted-foreground">
              {row.measurement}
            </div>
          </>
        );
      },
    },
    {
      id: "deviation",
      header: "Deviation",
      cell: (anomaly) => {
        const row = rowView(anomaly);
        return (
          <span className="numeric text-sm" title={row.deviationDetail}>
            {row.deviation}
          </span>
        );
      },
    },
    {
      id: "started",
      header: "Started",
      desktopOnly: true,
      cell: (anomaly) => (
        <time
          dateTime={anomaly.startedAt}
          className="whitespace-nowrap text-sm text-muted-foreground"
        >
          {rowView(anomaly).started}
        </time>
      ),
    },
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (anomaly) => <SuppressAction anomaly={anomaly} />,
    },
  ];

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="Which anomalies to show"
        className="inline-flex rounded-md border border-border bg-card p-0.5"
      >
        {DETECTED_VIEWS.map((option) => {
          const count = detectedViewCount({ view: option.id, counts });
          const active = option.id === view;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => onViewChange(option.id)}
              className={
                active
                  ? "rounded-sm bg-inset px-3 py-1 text-sm font-bold text-foreground"
                  : "rounded-sm px-3 py-1 text-sm text-muted-foreground hover:text-foreground"
              }
            >
              {/* The bold width is reserved so the control never jumps. */}
              <span className="inline-grid whitespace-nowrap">
                <span
                  aria-hidden
                  className="invisible col-start-1 row-start-1 font-bold"
                >
                  {option.label}
                </span>
                <span className="col-start-1 row-start-1 text-center">
                  {option.label}
                </span>
              </span>
              {count !== undefined && (
                <span className="ml-1.5 text-xs numeric">{count}</span>
              )}
            </button>
          );
        })}
      </div>
      {view === "open" && (
        <p className="text-sm text-muted-foreground">
          Confirmed anomalies and unusual readings that are being watched.
        </p>
      )}
      {view === "suppressed" && (
        <p className="text-sm text-muted-foreground">
          Anomalies someone hid from the Open list. They come back if the
          reading changes.
        </p>
      )}
      {view === "early" && (
        <p className="text-sm text-muted-foreground">
          Unusual readings that have not been confirmed yet. They don&apos;t
          notify anyone and become an anomaly if they persist.
        </p>
      )}
      {view === "history" && (
        <p className="text-sm text-muted-foreground">
          Anomalies that started between {formatDateTime(range.start)} and{" "}
          {formatDateTime(range.end)}, recovered ones included. Change the
          period with the time range in the top bar.
        </p>
      )}

      <QueryBoundary
        query={pageQuery}
        resource="anomalies"
        loading={<div className="space-y-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>}
        empty={({ scope }) => (
          <EmptyState
            title={
              view === "early"
                ? "No early signals"
                : view === "suppressed"
                  ? "No suppressed anomalies"
                  : view === "history"
                    ? "No anomalies in this period"
                    : scope === "visible"
                      ? "No open anomalies you can see"
                      : "No open anomalies"
            }
            description={emptyDescription({
              view,
              scope,
              hasChecks: checkNames.size > 0,
            })}
            actions={
              checkNames.size === 0 && scope === "all" && view === "open" ? (
                <Button asChild>
                  <Link to={resolveRoute(healthcheckRoutes.routes.create)}>
                    New health check
                  </Link>
                </Button>
              ) : undefined
            }
          />
        )}
        isEmpty={(page) => page.items.length === 0}
      >
        {({ items }) => (
          <DataTable
            data={items}
            columns={columns}
            getRowId={(anomaly) => anomaly.id}
            renderMobileCard={(anomaly) => {
              const row = rowView(anomaly);
              return (
                <div className="rounded-md border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      to={resolveRoute(catalogRoutes.routes.systemDetail, {
                        systemId: anomaly.systemId,
                      })}
                      className="truncate font-medium text-link hover:underline"
                    >
                      {row.systemName}
                    </Link>
                    <span className="inline-flex shrink-0 items-center gap-2 text-sm">
                      <StatusGlyph status={row.kind} />
                      {anomalyStateWord({ anomaly })}
                    </span>
                  </div>
                  <div className="mt-1 text-sm text-foreground">
                    {row.checkName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {row.measurement}
                  </div>
                  <div className="mt-2 text-sm" title={row.deviationDetail}>
                    {row.deviation}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Started {row.started}
                  </div>
                  <div className="mt-2">
                    <SuppressAction anomaly={anomaly} />
                  </div>
                </div>
              );
            }}
          />
        )}
      </QueryBoundary>

      {(cursors.length > 0 || nextCursor !== null) && (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={cursors.length === 0}
            onClick={() => setCursors((stack) => stack.slice(0, -1))}
          >
            Newer
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={nextCursor === null}
            onClick={() => {
              if (nextCursor !== null) {
                setCursors((stack) => [...stack, nextCursor]);
              }
            }}
          >
            Older
          </Button>
        </div>
      )}
    </div>
  );
};
