import React, { useMemo } from "react";
import {
  healthStatusToKind,
  type HealthCheckStatus,
} from "@checkstack/healthcheck-common";
import { HeartbeatStrip, cn, type HeartbeatBucket } from "@checkstack/ui";

interface HealthCheckSparklineProps {
  runs: Array<{
    status: HealthCheckStatus;
  }>;
  className?: string;
}

const SLOT_COUNT = 25;

/**
 * Per-run status track for a list row, oldest (left) to newest (right), drawn
 * as a Porcelain heartbeat strip: status is encoded as tick height and shape,
 * not hue alone, and the strip carries an accessible count summary.
 *
 * Runs come in chronological order from the API (oldest first). Missing slots
 * render as `nodata` ticks so the footprint stays fixed (no layout shift).
 */
export const HealthCheckSparkline: React.FC<HealthCheckSparklineProps> = ({
  runs,
  className,
}) => {
  const buckets = useMemo<HeartbeatBucket[]>(
    () =>
      Array.from({ length: SLOT_COUNT }, (_, i): HeartbeatBucket => {
        const status = runs[i]?.status;
        return status
          ? { status: healthStatusToKind({ status }), label: `Run ${i + 1}` }
          : { status: "nodata" };
      }),
    [runs],
  );

  return (
    <HeartbeatStrip
      buckets={buckets}
      height={16}
      ariaLabel="Recent runs"
      className={cn("w-[88px]", className)}
    />
  );
};
