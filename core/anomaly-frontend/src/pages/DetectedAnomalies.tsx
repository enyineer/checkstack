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
import { resolveRoute } from "@checkstack/common";
import {
  Button,
  EmptyState,
  Skeleton,
  StatusGlyph,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  QueryBoundary,
} from "@checkstack/ui";
import {
  DETECTED_VIEWS,
  anomalyPageInput,
  anomalyStateWord,
  describeDeviation,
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
              {option.label}
              {count !== undefined && (
                <span className="ml-1.5 font-mono text-xs numeric">{count}</span>
              )}
            </button>
          );
        })}
      </div>
      {view === "early" && (
        <p className="text-sm text-muted-foreground">
          Unusual readings that have not been confirmed yet. They don&apos;t
          notify anyone and become an anomaly if they persist.
        </p>
      )}
      {view === "history" && (
        <p className="text-sm text-muted-foreground">
          Anomalies that started in the selected time range, recovered ones
          included.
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
                : view === "open"
                  ? scope === "visible"
                    ? "No open anomalies you can see"
                    : "No open anomalies"
                  : "No anomalies to show"
            }
            description={
              view === "open" && scope === "all"
                ? "Anomaly detection compares each health check result with its learned baseline. Nothing is out of the ordinary right now."
                : "Nothing matches this view and filter."
            }
          />
        )}
        isEmpty={(page) => page.items.length === 0}
      >
        {({ items }) => (<div className="rounded-md border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>State</TableHead>
                <TableHead>System</TableHead>
                <TableHead>Health check and field</TableHead>
                <TableHead>Deviation</TableHead>
                <TableHead>Started</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((anomaly) => {
                const field = parseFieldPath(anomaly.fieldPath);
                const kind = anomalyStateToKind({ state: anomaly.state });
                const systemName =
                  systemNames.get(anomaly.systemId) ?? "Unknown system";
                const environmentName = anomaly.environmentId
                  ? environmentNames.get(anomaly.environmentId)
                  : undefined;
                return (
                  <TableRow key={anomaly.id}>
                    <TableCell>
                      <span className="inline-flex items-center gap-2">
                        <StatusGlyph status={kind} />
                        {anomalyStateWord({ anomaly })}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Link
                        to={resolveRoute(catalogRoutes.routes.systemDetail, {
                          systemId: anomaly.systemId,
                        })}
                        className="font-mono text-link hover:underline"
                      >
                        {systemName}
                      </Link>
                      {environmentName && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {environmentName}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="text-foreground">
                        {checkNames.get(anomaly.configurationId) ??
                          "Health check"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {field.label}
                        {field.source && ` · ${field.source}`}
                        {anomaly.kind === "drift" && " · drift"}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-sm numeric">
                      {describeDeviation({ anomaly })}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      <time dateTime={anomaly.startedAt}>
                        {formatDistanceToNow(new Date(anomaly.startedAt), {
                          addSuffix: true,
                        })}
                      </time>
                    </TableCell>
                    <TableCell className="text-right">
                      <SuppressAction anomaly={anomaly} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>)}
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
