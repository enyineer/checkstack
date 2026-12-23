import {
  usePluginClient,
  type QueryProcedureOutput,
} from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  ClickableCard,
  StatTile,
  StatusBadge,
  EmptyState,
  QueryBoundary,
  Skeleton,
  formatNumber,
  formatSpanDuration,
  formatRelativeTime,
} from "@checkstack/ui";
import { Network, Waypoints } from "lucide-react";
import { TracestreamApi } from "@checkstack/tracestream-common";
import { ImportantEventsTimeline } from "../ImportantEventsTimeline";

export interface OverviewTabProps {
  streamId: string;
  /** Open a trace in the Traces tab. */
  onOpenTrace: (traceId: string) => void;
}

/**
 * Overview tab: headline stat tiles (24h traces / error traces / retained /
 * spans), the top services by span volume, the slowest retained traces (each a
 * quick link into the Traces tab) and the important-events feed. All reads come
 * from `getStreamOverview` + `listImportantEvents`; resource-scoped activity
 * signals auto-invalidate them.
 */
export function OverviewTab({ streamId, onOpenTrace }: OverviewTabProps) {
  const client = usePluginClient(TracestreamApi);

  const overviewRead = client.getStreamOverview.useGatedQuery({ streamId });
  const events = client.listImportantEvents.useGatedQuery({ streamId });

  return (
    <div className="space-y-6">
      <QueryBoundary
        query={overviewRead}
        resource="the stream overview"
        loading={
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} variant="card" />
            ))}
          </div>
        }
      >
        {(overview) => (
          <OverviewBody overview={overview} onOpenTrace={onOpenTrace} />
        )}
      </QueryBoundary>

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
            {(data) => <ImportantEventsTimeline events={data.events} />}
          </QueryBoundary>
        </CardContent>
      </Card>
    </div>
  );
}

type StreamOverview = QueryProcedureOutput<
  typeof TracestreamApi,
  "getStreamOverview"
>;

/** The overview's tiles and cards, from a LOADED overview. */
function OverviewBody({
  overview,
  onOpenTrace,
}: {
  overview: StreamOverview;
  onOpenTrace: (traceId: string) => void;
}) {
  const totals = overview.totals24h;
  const topServices = overview.topServices;
  const slowest = overview.slowestRetained;
  const maxSpanCount = Math.max(1, ...topServices.map((s) => s.spanCount));
  const droppedSpans = overview.droppedSpansCount;
  const droppedTraces = overview.droppedTracesCount;
  const droppedInTransit = overview.droppedInTransitCount;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <>
            <StatTile
              label="Traces (24h)"
              value={formatNumber(totals?.traces ?? 0)}
              footer={countLabel({ count: totals?.spans ?? 0, singular: "span" })}
            />
            <StatTile
              label="Error traces (24h)"
              value={formatNumber(totals?.errorTraces ?? 0)}
              tone={(totals?.errorTraces ?? 0) > 0 ? "danger" : "neutral"}
            />
            <StatTile
              label="Kept in full (24h)"
              value={formatNumber(totals?.retainedTraces ?? 0)}
              hoverTitle="Traces whose individual steps were kept, as decided by the sampling policy."
            />
            <StatTile
              label="Last received"
              value={
                overview?.lastReceivedAt
                  ? formatRelativeTime(overview.lastReceivedAt)
                  : "never"
              }
              hoverTitle="Most recent span activity on this stream."
            />
            <StatTile
              label="Steps not stored"
              value={formatNumber(droppedSpans)}
              hoverTitle="Trace steps (spans) that were not stored because a rate limit or size limit was reached."
              tone={droppedSpans > 0 ? "warning" : "neutral"}
            />
            <StatTile
              label="Traces trimmed"
              value={formatNumber(droppedTraces)}
              hoverTitle="Traces kept only as a summary because too many full traces arrived in one hour."
              tone={droppedTraces > 0 ? "warning" : "neutral"}
            />
            <StatTile
              label="Lost on the way"
              value={formatNumber(droppedInTransit)}
              hoverTitle="Trace steps lost while a satellite was disconnected from Checkstack."
              tone={droppedInTransit > 0 ? "warning" : "neutral"}
            />
          </>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Top services</CardTitle>
            <CardDescription>Busiest services in the last 24 hours.</CardDescription>
          </CardHeader>
          <CardContent>
            {topServices.length === 0 ? (
              <EmptyState
                icon={<Network className="h-6 w-6" />}
                title="No services yet"
                description="Services appear once spans arrive on this stream."
              />
            ) : (
              <ul className="space-y-2">
                {topServices.map((service) => (
                  <li key={service.serviceName} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate text-foreground">
                        {service.serviceName}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {formatNumber(service.spanCount)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-inset">
                      <div
                        className="h-full bg-[hsl(var(--chart-1))]"
                        style={{
                          width: `${(service.spanCount / maxSpanCount) * 100}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Slowest retained traces</CardTitle>
            <CardDescription>
              Longest traces kept in the last 24 hours. Click a trace to see its timeline.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {slowest.length === 0 ? (
              <EmptyState
                icon={<Waypoints className="h-6 w-6" />}
                title="No retained traces yet"
                description="Retained traces show up here once sampling keeps some."
              />
            ) : (
              <ul className="divide-y divide-border">
                {slowest.map((trace) => (
                  <li key={trace.traceId}>
                    <ClickableCard
                      onActivate={() => onOpenTrace(trace.traceId)}
                      ariaLabel={`Open trace ${trace.rootSpanName ?? "unknown"}`}
                      className="flex w-full items-center justify-between gap-3 bg-card py-2 text-left hover:bg-surface-inset"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {trace.rootSpanName ?? "unknown"}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {trace.rootServiceName ?? "unknown service"} ·{" "}
                          {formatRelativeTime(trace.startTs)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {trace.hasError && (
                          <StatusBadge status="down" label="Error" />
                        )}
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                          {formatSpanDuration(trace.durationMs)}
                        </span>
                      </span>
                    </ClickableCard>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
