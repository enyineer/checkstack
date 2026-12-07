import * as React from "react";
import { useMemo } from "react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../../utils";
import { formatDateTime } from "../../formatting";
import {
  HEARTBEAT_DEFAULT_HEIGHT,
  autoHeartbeatAxis,
  heartbeatAriaSummary,
  heartbeatBucketTitle,
  heartbeatTickHeight,
  type HeartbeatAxisTick,
  type HeartbeatBucket,
} from "./HeartbeatStrip.logic";

export type { HeartbeatBucket, HeartbeatAxisTick } from "./HeartbeatStrip.logic";

const tickClass: Record<StatusKind, string> = {
  up: "bg-status-up opacity-[0.55]",
  degraded: "bg-status-degraded",
  down: "bg-status-down",
  maintenance: "hatch",
  nodata: "bg-status-nodata",
  paused: "bg-muted-foreground opacity-60",
};

export interface HeartbeatStripProps {
  /** Buckets oldest-first (left -> right). */
  buckets: ReadonlyArray<HeartbeatBucket>;
  /** Strip height in px. Defaults to 20. */
  height?: number;
  /** Axis under the strip: explicit ticks, `"auto"` ("-24h ... now"), or none. */
  axis?: { ticks: ReadonlyArray<HeartbeatAxisTick> } | "auto";
  /** Accessible summary prefix, e.g. "24 h". The counts are appended. */
  ariaLabel: string;
  /** Makes each bucket a button. */
  onBucketClick?: (index: number) => void;
  className?: string;
}

/** Axis row under a heartbeat strip: mono 12px muted labels. */
export const HeartbeatAxis: React.FC<{
  ticks: ReadonlyArray<HeartbeatAxisTick>;
  className?: string;
}> = ({ ticks, className }) => (
  <div
    aria-hidden
    className={cn(
      "relative mt-1 h-4 font-mono text-xs text-muted-foreground",
      className,
    )}
  >
    {ticks.map((tick) => (
      <span
        key={`${tick.at}-${tick.label}`}
        className="absolute top-0 whitespace-nowrap"
        style={
          tick.at >= 1
            ? { right: 0 }
            : tick.at <= 0
              ? { left: 0 }
              : { left: `${tick.at * 100}%`, transform: "translateX(-50%)" }
        }
      >
        {tick.label}
      </span>
    ))}
  </div>
);

/**
 * Heartbeat strip: one tick per time bucket, with status encoded as TICK
 * HEIGHT (up short, degraded mid, down full, maintenance full + hatched,
 * no data a 1px dot). Static: nothing animates, so it needs no low-power
 * fallback. Replaces the old `UptimeRibbon`.
 */
export const HeartbeatStrip: React.FC<HeartbeatStripProps> = ({
  buckets,
  height = HEARTBEAT_DEFAULT_HEIGHT,
  axis,
  ariaLabel,
  onBucketClick,
  className,
}) => {
  const summary = useMemo(
    () => heartbeatAriaSummary({ buckets, prefix: ariaLabel }),
    [buckets, ariaLabel],
  );
  const ticks = useMemo(
    () =>
      axis === undefined
        ? undefined
        : axis === "auto"
          ? autoHeartbeatAxis({ buckets })
          : axis.ticks,
    [axis, buckets],
  );

  return (
    <div className={cn("w-full", className)}>
      <div
        role="img"
        aria-label={summary}
        className="flex w-full items-end gap-px"
        style={{ height }}
      >
        {buckets.map((bucket, index) => {
          const title = heartbeatBucketTitle({
            bucket,
            formatTime: formatDateTime,
          });
          const tick = (
            <span
              className={cn("block w-full", tickClass[bucket.status])}
              style={{ height: heartbeatTickHeight({ status: bucket.status, height }) }}
            />
          );
          const key = `${bucket.start?.getTime() ?? "run"}-${index}`;
          return onBucketClick ? (
            <button
              key={key}
              type="button"
              title={title}
              aria-label={title}
              data-status={bucket.status}
              onClick={() => onBucketClick(index)}
              className="flex h-full min-w-[2px] flex-[1_0_2px] items-end hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {tick}
            </button>
          ) : (
            <span
              key={key}
              title={title}
              data-status={bucket.status}
              className="flex h-full min-w-[2px] flex-[1_0_2px] items-end"
            >
              {tick}
            </span>
          );
        })}
      </div>
      {ticks && ticks.length > 0 && <HeartbeatAxis ticks={ticks} />}
    </div>
  );
};
