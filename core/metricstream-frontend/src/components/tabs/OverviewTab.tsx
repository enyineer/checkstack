import { STREAM_FACT_LABELS } from "@checkstack/telemetry-common";
import { AddSourceHint } from "@checkstack/telemetry-frontend";
import { usePluginClient } from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatTile,
  QueryBoundary,
  Skeleton,
  formatNumber,
  formatRelativeTime,
} from "@checkstack/ui";
import {
  MetricstreamApi,
  type StreamOverview,
} from "@checkstack/metricstream-common";
import {
  seriesUsageRatio,
  seriesUsageTone,
  seriesUsagePercent,
} from "../../lib/usage-tone";
import { currentValuesPerMinute } from "../../lib/current-rate";
import { MetricQuickChart } from "../MetricQuickChart";
import { ImportantEventsTimeline } from "../ImportantEventsTimeline";

export interface OverviewTabProps {
  streamId: string;
}

/**
 * Overview tab: headline stat tiles (rate, last received, cardinality usage
 * with a cap-warning tone, dropped counters), the important-events feed and a
 * metric quick-chart. All reads come from existing contract procs;
 * resource-scoped activity signals auto-invalidate them.
 */
export function OverviewTab({ streamId }: OverviewTabProps) {
  const client = usePluginClient(MetricstreamApi);

  const overviewRead = client.getStreamOverview.useGatedQuery({ streamId });
  const eventsRead = client.listImportantEvents.useGatedQuery({ streamId });

  return (
    <div className="space-y-6">
      <AddSourceHint signal="metrics" streamId={streamId} />
      {/* A failed overview read shows the error, never zeroed tiles. */}
      <QueryBoundary
        query={overviewRead}
        resource="stream activity"
        loading={
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} variant="card" />
            ))}
          </div>
        }
      >
        {(overview) => <OverviewTiles overview={overview} />}
      </QueryBoundary>

      <MetricQuickChart streamId={streamId} />

      <Card>
        <CardHeader>
          <CardTitle>Important events</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryBoundary
            query={eventsRead}
            resource="important events"
            loading={<Skeleton variant="card" />}
          >
            {(events) => <ImportantEventsTimeline events={events.events} />}
          </QueryBoundary>
        </CardContent>
      </Card>
    </div>
  );
}

/** The headline stat tiles of a loaded overview. */
function OverviewTiles({ overview }: { overview: StreamOverview }) {
  const activity = overview.activity;
  const seriesCount = overview.seriesCount;
  const seriesCap = overview.seriesCap;
  const usageRatio = seriesUsageRatio({ seriesCount, seriesCap });
  const droppedSeries = activity?.droppedSeriesCount ?? 0;
  const droppedDatapoints = activity?.droppedDatapointsCount ?? 0;
  const droppedInTransit = activity?.droppedInTransitCount ?? 0;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <>
        <StatTile
          // Five tiles in two columns: the first takes a row, so none is left alone.
          className="col-span-2 lg:col-span-1"
          label={STREAM_FACT_LABELS.valuesPerMinute}
          value={formatNumber(
            currentValuesPerMinute({ activity }),
          )}
        />
        <StatTile
          label={STREAM_FACT_LABELS.lastReceived}
          value={
            activity?.lastReceivedAt
              ? formatRelativeTime(activity.lastReceivedAt)
              : "Never"
          }
        />
        <StatTile
          label="Series used"
          hoverTitle="How many different series (a metric with its labels) this stream stores, out of the number it allows."
          value={`${formatNumber(seriesCount)} of ${formatNumber(seriesCap)}`}
          tone={seriesUsageTone(usageRatio)}
          footer={
            <span className="text-xs text-muted-foreground tabular-nums">
              {seriesUsagePercent(usageRatio)}% of the limit
            </span>
          }
        />
        <StatTile
          label="Series not stored"
          value={formatNumber(droppedSeries)}
          tone={droppedSeries > 0 ? "warning" : "neutral"}
          footer={
            droppedDatapoints > 0 ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {countLabel({ count: droppedDatapoints, singular: "value" })} not stored
              </span>
            ) : undefined
          }
        />
        <StatTile
          label={STREAM_FACT_LABELS.notReceived}
          hoverTitle="Values that were sent but never arrived, for example while a satellite had no connection."
          value={formatNumber(droppedInTransit)}
          tone={droppedInTransit > 0 ? "warning" : "neutral"}
        />
      </>
    </div>
  );
}
