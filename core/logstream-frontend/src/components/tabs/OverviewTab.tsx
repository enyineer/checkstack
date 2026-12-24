import { countLabel } from "@checkstack/common";
import { currentRatePerMinute, STREAM_FACT_LABELS } from "@checkstack/telemetry-common";
import { AddSourceHint } from "@checkstack/telemetry-frontend";
import { useMemo, useState } from "react";
import { readyData, useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChartCard,
  ClickableCard,
  StatTile,
  StackedTimeline,
  StatusBadge,
  EmptyState,
  QueryBoundary,
  Skeleton,
  formatNumber,
  formatRelativeTime,
} from "@checkstack/ui";
import {
  logSeverityToKind,
  LogstreamApi,
  type ImportantEvent,
  type SeverityBand,
  type StreamOverview,
} from "@checkstack/logstream-common";
import { ScrollText } from "lucide-react";
import { severityBandLabel } from "../../lib/severity-tone";
import {
  SEVERITY_STACK_LABELS,
  toStackedBuckets,
} from "../../lib/severity-buckets";
import { toggleBand } from "../../lib/explore-filters";
import { PatternTemplate } from "../PatternTemplate";
import { ImportantEventsTimeline } from "../ImportantEventsTimeline";
import { SeverityBandPills } from "../SeverityBandPills";

export interface OverviewTabProps {
  streamId: string;
  onExploreEvent: (event: ImportantEvent) => void;
  onExplorePattern: (patternId: string) => void;
}

/**
 * Overview tab: headline stat tiles, a severity stacked timeline over the
 * range of the top bar, the important-events feed and the busiest patterns. All reads come
 * from existing contract procs; same-plugin signals auto-invalidate them.
 */
export function OverviewTab({
  streamId,
  onExploreEvent,
  onExplorePattern,
}: OverviewTabProps) {
  const client = usePluginClient(LogstreamApi);
  const { start, end } = useGlobalScope().resolved;

  const overview = client.getStreamOverview.useGatedQuery({ streamId });

  // Keep the last chart while the range moves on: it must not flash.
  const buckets = client.getSeverityBuckets.useGatedQuery(
    { streamId, from: start, to: end },
    { keepPrevious: true },
  );

  const events = client.listImportantEvents.useGatedQuery({ streamId });

  // Top patterns card: its own volume-ordered, severity-filterable query
  // (hidden patterns are excluded server-side by default). Keep-previous so
  // toggling a band never flashes the card empty.
  const [patternBands, setPatternBands] = useState<SeverityBand[]>([]);
  const topPatterns = client.listPatterns.useGatedQuery(
    {
      streamId,
      limit: 5,
      orderBy: "totalCount",
      ...(patternBands.length > 0 ? { bands: patternBands } : {}),
    },
    { keepPrevious: true },
  );

  const bucketsData = readyData(buckets);
  const stacked = useMemo(
    () =>
      bucketsData
        ? toStackedBuckets({
            points: bucketsData.points,
            grain: bucketsData.grain,
          })
        : [],
    [bucketsData],
  );

  // Every card sits in a QueryBoundary: a failed read shows its error (never
  // zero tiles or "No ..."), a denied one renders nothing.
  return (
    <div className="space-y-6">
      <AddSourceHint signal="logs" streamId={streamId} />
      <QueryBoundary
        query={overview}
        resource="the stream overview"
        loading={
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} variant="card" />
            ))}
          </div>
        }
      >
        {(data) => <OverviewTiles overview={data} />}
      </QueryBoundary>

      <ChartCard title="Severity over time">
        <QueryBoundary
          query={buckets}
          resource="log volume"
          loading={<Skeleton variant="chart" />}
          isEmpty={() => stacked.length === 0}
          empty={
            <EmptyState
              title="No logs in this time range"
              description="Choose a longer time range at the top, or check that a source sends to this stream."
              footprint="chart"
            />
          }
        >
          {() => (
            <StackedTimeline
              unit="line"
              buckets={stacked}
              ariaLabel="Log severity counts over time"
              toneLabels={SEVERITY_STACK_LABELS}
              height={140}
            />
          )}
        </QueryBoundary>
      </ChartCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Important events</CardTitle>
          </CardHeader>
          <CardContent>
            <QueryBoundary
              query={events}
              resource="important events"
              loading={<Skeleton variant="row" />}
            >
              {(data) => (
                <ImportantEventsTimeline
                  events={data.events}
                  onEventClick={onExploreEvent}
                />
              )}
            </QueryBoundary>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="gap-2">
            <CardTitle>Top patterns</CardTitle>
            <SeverityBandPills
              value={patternBands}
              onToggle={(band) =>
                setPatternBands((bands) => toggleBand(bands, band))
              }
            />
          </CardHeader>
          <CardContent>
            <QueryBoundary
              query={topPatterns}
              resource="patterns"
              loading={<Skeleton variant="row" />}
              empty={
                <EmptyState
                  icon={<ScrollText className="h-6 w-6" />}
                  title={
                    patternBands.length > 0
                      ? "No patterns match this severity"
                      : "No patterns yet"
                  }
                  description={
                    patternBands.length > 0
                      ? "No pattern has this severity. Clear the filter to see all patterns."
                      : "Patterns appear once the first logs arrive."
                  }
                />
              }
            >
              {(patterns) => (
                <ul className="space-y-2">
                  {patterns.map((pattern) => (
                    <li key={pattern.id}>
                      <ClickableCard
                        onActivate={() => onExplorePattern(pattern.id)}
                        ariaLabel={`Explore pattern ${pattern.template}`}
                        className="flex items-start justify-between gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-surface-inset"
                      >
                        <PatternTemplate
                          template={pattern.template}
                          className="min-w-0 flex-1"
                        />
                        <span className="flex shrink-0 items-center gap-2">
                          <StatusBadge
                            status={logSeverityToKind({ band: pattern.band })}
                            label={severityBandLabel(pattern.band)}
                          />
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {countLabel({ count: pattern.totalCount, singular: "line" })}
                          </span>
                        </span>
                      </ClickableCard>
                    </li>
                  ))}
                </ul>
              )}
            </QueryBoundary>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** The headline stat tiles of a loaded stream overview. */
function OverviewTiles({ overview }: { overview: StreamOverview }) {
  const totals = overview.last24hSeverityTotals;
  const errors24h = (totals?.error ?? 0) + (totals?.fatal ?? 0);
  const droppedInTransit = overview.activity?.droppedInTransitCount ?? 0;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <StatTile
        // Five tiles in two columns: the first takes a row, so none is left alone.
        className="col-span-2 lg:col-span-1"
        label={STREAM_FACT_LABELS.linesPerMinute}
        value={formatNumber(
          currentRatePerMinute({
            rate: overview.activity?.approxRatePerMinute,
            lastReceivedAt: overview.activity?.lastReceivedAt,
          }),
        )}
      />
      <StatTile
        label={STREAM_FACT_LABELS.lastReceived}
        value={
          overview.activity?.lastReceivedAt
            ? formatRelativeTime(overview.activity.lastReceivedAt)
            : "Never"
        }
      />
      <StatTile
        label="Errors (24h)"
        value={formatNumber(errors24h)}
        tone={errors24h > 0 ? "danger" : "neutral"}
      />
      <StatTile
        label="Warnings (24h)"
        value={formatNumber(totals?.warn ?? 0)}
        tone={(totals?.warn ?? 0) > 0 ? "warning" : "neutral"}
      />
      <StatTile
        label={STREAM_FACT_LABELS.notReceived}
        hoverTitle="Lines that were sent but never arrived, for example while a satellite had no connection."
        value={formatNumber(droppedInTransit)}
        tone={droppedInTransit > 0 ? "warning" : "neutral"}
      />
    </div>
  );
}
