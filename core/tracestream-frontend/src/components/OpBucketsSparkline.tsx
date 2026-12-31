import { useMemo, type ReactNode } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  FactList,
  QueryErrorState,
  Sparkline,
  Skeleton,
  cn,
  formatNumber,
  formatSpanDuration,
  statusKindStyles,
} from "@checkstack/ui";
import { TracestreamApi } from "@checkstack/tracestream-common";

export interface OpBucketsSparklineProps {
  streamId: string;
  serviceName: string;
  spanName: string;
  from: Date;
  to: Date;
}

/**
 * Per-operation activity: a span-volume sparkline plus headline aggregates
 * (calls, error rate, peak p95) over the window, from `getOpBuckets`. The bucket
 * grain is picked by the backend from the window width.
 */
export function OpBucketsSparkline({
  streamId,
  serviceName,
  spanName,
  from,
  to,
}: OpBucketsSparklineProps) {
  const client = usePluginClient(TracestreamApi);
  const read = client.getOpBuckets.useGatedQuery({
    streamId,
    serviceName,
    spanName,
    from,
    to,
  });
  const data = read.state === "ready" ? read.data : undefined;

  const stats = useMemo(() => {
    const buckets = data?.buckets ?? [];
    let spans = 0;
    let errors = 0;
    let peakP95 = 0;
    for (const b of buckets) {
      spans += b.spanCount;
      errors += b.errorCount;
      if (b.p95Ms !== null && b.p95Ms > peakP95) peakP95 = b.p95Ms;
    }
    return {
      spans,
      errorRate: spans > 0 ? errors / spans : 0,
      peakP95,
      values: buckets.map((b) => b.spanCount),
    };
  }, [data]);

  if (read.state === "loading") {
    return <Skeleton variant="text" className="h-8 w-full" />;
  }
  // Never show zero calls / 0% errors for a read that failed or was denied.
  if (read.state === "error") {
    return (
      <QueryErrorState
        compact
        error={read.error}
        resource="activity"
        onRetry={() => void read.refetch()}
      />
    );
  }
  if (read.state !== "ready") return null;

  const hasError = stats.errorRate > 0;

  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <Sparkline
          values={stats.values.length > 0 ? stats.values : [0, 0]}
          tone={hasError ? "warning" : "neutral"}
          height={28}
          ariaLabel={`${spanName} span volume over time`}
        />
      </div>
      <FactList
        layout="stacked"
        size="sm"
        className="shrink-0 grid-flow-col grid-cols-none gap-x-4 text-right"
        facts={[
          { label: "Calls", value: <StatValue>{formatNumber(stats.spans)}</StatValue> },
          {
            label: "Errors",
            value: (
              <StatValue warn={hasError}>
                {`${(stats.errorRate * 100).toFixed(stats.errorRate < 0.01 ? 2 : 1)}%`}
              </StatValue>
            ),
          },
          {
            label: "Peak p95",
            value: <StatValue>{formatSpanDuration(stats.peakP95)}</StatValue>,
          },
        ]}
      />
    </div>
  );
}

function StatValue({
  children,
  warn = false,
}: {
  children: ReactNode;
  warn?: boolean;
}) {
  return (
    <span
      className={cn(
        "font-medium tabular-nums",
        warn ? statusKindStyles.degraded.text : "text-foreground",
      )}
    >
      {children}
    </span>
  );
}
