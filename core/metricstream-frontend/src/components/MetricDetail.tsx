import { usePluginClient } from "@checkstack/frontend-api";
import {
  QueryErrorState, Badge, Skeleton } from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import {
  MetricstreamApi,
  type MetricSeriesInfo,
} from "@checkstack/metricstream-common";

export interface MetricDetailProps {
  streamId: string;
  metricName: string;
}

/** Render a compact `key=value` label chip row for a sample series. */
function seriesLabels(series: MetricSeriesInfo): string {
  const entries = Object.entries(series.labels);
  if (entries.length === 0) return "(no labels)";
  return entries.map(([k, v]) => `${k}="${v}"`).join(", ");
}

/**
 * Expanded metric detail: the metric's DISTINCT label keys and a bounded sample
 * of concrete series, for cardinality context. Fetched lazily - this only
 * mounts when its accordion row is open.
 */
export function MetricDetail({ streamId, metricName }: MetricDetailProps) {
  const client = usePluginClient(MetricstreamApi);
  const keysRead = client.listLabelKeys.useGatedQuery({
    streamId,
    metricName,
  });
  const seriesRead = client.listMetricSeries.useGatedQuery({
    streamId,
    metricName,
    limit: 20,
  });

  return (
    <div className="space-y-4 pl-2">
      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">
          Label keys
        </p>
        {keysRead.state === "error" ? (
          <QueryErrorState compact error={keysRead.error} resource="the label keys" onRetry={() => void keysRead.refetch()} />
        ) : keysRead.state === "ready" ? keysRead.data.keys.length === 0 ? (
          <p className="text-sm text-muted-foreground">No labels on this metric.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {keysRead.data.keys.map((key) => (
              <Badge key={key} variant="secondary">
                {key}
              </Badge>
            ))}
          </div>
        ) : (
          keysRead.state === "loading" ? (
            <Skeleton variant="text" className="h-5 w-40" />
          ) : null
        )}
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">
          Sample series
        </p>
        {seriesRead.state === "error" ? (
          <QueryErrorState compact error={seriesRead.error} resource="the series" onRetry={() => void seriesRead.refetch()} />
        ) : seriesRead.state === "ready" ? seriesRead.data.series.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No series recorded yet.
          </p>
        ) : (
          <ul className="space-y-1">
            {seriesRead.data.series.map((s) => (
              <li
                key={s.id}
                className="truncate font-mono text-xs text-muted-foreground"
                title={seriesLabels(s)}
              >
                {seriesLabels(s)}
              </li>
            ))}
          </ul>
        ) : (
          seriesRead.state === "loading" ? (
            <div className="space-y-1.5" aria-busy="true">
              <Skeleton variant="text" className="h-4 w-3/4" />
              <Skeleton variant="text" className="h-4 w-2/3" />
            </div>
          ) : null
        )}
        {seriesRead.state === "ready" && seriesRead.data.series.length >= 20 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Showing the first {countLabel({ count: 20, singular: "series", plural: "series" })}.
          </p>
        )}
      </div>
    </div>
  );
}
