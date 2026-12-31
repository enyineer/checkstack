import React from "react";
import {
  levelIncludes,
  type ReportLevel,
} from "@checkstack/usage-reporting-common";
import { useUsageReportingStatus } from "../hooks";

/**
 * What the installed plugins contribute to a report at `level`, in words: each
 * metric's label, what it counts and the level that sends it. Nothing is shown
 * when no plugin contributes a metric at this level.
 */
export function ContributedMetricsList({
  level,
}: {
  level: ReportLevel;
}): React.ReactElement | undefined {
  const { data } = useUsageReportingStatus();
  const metrics = (data?.contributedMetrics ?? []).filter((metric) =>
    levelIncludes({ level, atLeast: metric.level }),
  );
  if (metrics.length === 0) return undefined;
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">What each plugin metric counts</p>
      <ul className="space-y-1 text-sm text-muted-foreground">
        {metrics.map((metric) => (
          <li key={`${metric.kind}:${metric.key}`}>
            <span className="font-medium text-foreground">{metric.label}</span>
            {metric.unit ? ` (${metric.unit})` : ""}: {metric.description}
          </li>
        ))}
      </ul>
    </div>
  );
}
