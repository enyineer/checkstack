import type { TimeRange } from "@checkstack/common";
import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  AnomalyApi,
  type AnomalyCounts,
} from "@checkstack/anomaly-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import {
  Button,
  SegmentedControl,
  formatDateTime,
  EmptyState,
  Skeleton,
  QueryBoundary,
} from "@checkstack/ui";
import { AnomalyTable } from "../components/AnomalyTable";
import {
  DETECTED_VIEWS,
  anomalyFilterKey,
  anomalyPageInput,
  detectedView,
  emptyDescription,
  detectedViewCount,
  type DetectedView,
} from "./anomaliesPage.logic";

interface DetectedAnomaliesProps {
  view: DetectedView;
  onViewChange: (view: DetectedView) => void;
  systemId: string | undefined;
  environmentId: string | undefined;
  range: { start: Date; end: Date };
  timeRange: TimeRange;
  counts: AnomalyCounts | undefined;
  systemNames: ReadonlyMap<string, string>;
  checkNames: ReadonlyMap<string, string>;
  environmentNames: ReadonlyMap<string, string>;
}

/**
 * The Detected tab: one keyset-paged table of anomalies with an Open /
 * Possible / Ignored / History switch. History follows the top bar's time range.
 */
export const DetectedAnomalies: React.FC<DetectedAnomaliesProps> = ({
  view,
  onViewChange,
  systemId,
  environmentId,
  range,
  timeRange,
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
  const filterKey = anomalyFilterKey({ view, systemId, environmentId, timeRange });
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
      <SegmentedControl
        ariaLabel="Which anomalies to show"
        value={view}
        onValueChange={onViewChange}
        options={DETECTED_VIEWS.map((option) => ({
          value: option.id,
          label: option.label,
          count: detectedViewCount({ view: option.id, counts }),
        }))}
      />
      <p className="text-sm text-muted-foreground">
        {detectedView({ view }).description}
        {view === "history" &&
          ` It is ${formatDateTime(range.start)} to ${formatDateTime(range.end)}; change it with the time range at the top.`}
      </p>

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
              view === "open" && scope === "visible"
                ? "No open anomalies you can see"
                : detectedView({ view }).emptyTitle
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
          <AnomalyTable
            anomalies={items}
            nameBy="system"
            systemNames={systemNames}
            checkNames={checkNames}
            environmentNames={environmentNames}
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
