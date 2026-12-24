import * as React from "react";
import { useMemo } from "react";
import type { StatusKind } from "@checkstack/common";
import { cn, focusRing } from "../../utils";
import { formatDateTime } from "../../formatting";
import { ChartNoData } from "../charts/ChartNoData";
import { useBarBudget } from "../charts/use-bar-budget";
import {
  HEARTBEAT_DEFAULT_HEIGHT,
  autoHeartbeatAxis,
  heartbeatAriaSummary,
  heartbeatBucketTitle,
  heartbeatTickHeight,
  mergeHeartbeatBuckets,
  type HeartbeatAxisTick,
  type HeartbeatBucket,
} from "./HeartbeatStrip.logic";

export type { HeartbeatBucket, HeartbeatAxisTick } from "./HeartbeatStrip.logic";

const tickClass: Record<StatusKind, string> = {
  up: "bg-status-up-quiet",
  degraded: "bg-status-degraded",
  down: "bg-status-down",
  maintenance: "hatch",
  nodata: "bg-status-nodata",
  paused: "bg-status-paused-quiet",
};

export interface HeartbeatStripProps {
  /**
   * Buckets oldest-first (left -> right). More than fit (one per 3px) are merged
   * with their neighbors; the worst status wins.
   */
  buckets: ReadonlyArray<HeartbeatBucket>;
  /** Strip height in px. Defaults to 20. */
  height?: number;
  /** Axis under the strip: explicit ticks, `"auto"` ("24 h ago ... now"), or none. */
  axis?: { ticks: ReadonlyArray<HeartbeatAxisTick> } | "auto";
  /** Accessible summary prefix, e.g. "24 h". The counts are appended. */
  ariaLabel: string;
  /**
   * Makes each tick a button. The index is that of a bucket in `buckets`; a tick
   * of merged buckets opens its worst one.
   */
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
    {ticks.map((tick, index) => (
      <span
        key={`${tick.at}-${tick.label}`}
        className={cn(
          "absolute top-0 whitespace-nowrap",
          // On a phone five labels run into each other: every second one goes.
          ticks.length > 3 && index % 2 === 1 && "max-sm:hidden",
        )}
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
  const { ref, maxBars } = useBarBudget();
  const drawn = useMemo(
    () => mergeHeartbeatBuckets({ buckets, max: maxBars }),
    [buckets, maxBars],
  );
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

  if (buckets.length === 0) {
    return <ChartNoData ariaLabel={ariaLabel} height={height} className={className} />;
  }

  return (
    // `min-w-0` + `overflow-hidden`: the strip takes the width its parent gives
    // it and never pushes past it (a grid/flex parent would otherwise let it
    // overflow onto the neighboring percentage and axis labels). Buckets that
    // do not fit are merged, so a tick always keeps its width beside the gap.
    <div
      ref={ref}
      data-testid="heartbeat-strip"
      className={cn("w-full min-w-0", className)}
    >
      <div
        role="img"
        aria-label={summary}
        className="flex w-full min-w-0 items-end gap-px overflow-hidden"
        style={{ height }}
      >
        {drawn.map(({ bucket, index }) => {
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
              className={cn(focusRing, "flex h-full min-w-0 flex-1 items-end hover:bg-hover")}
            >
              {tick}
            </button>
          ) : (
            <span
              key={key}
              title={title}
              data-status={bucket.status}
              className="flex h-full min-w-0 flex-1 items-end"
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
