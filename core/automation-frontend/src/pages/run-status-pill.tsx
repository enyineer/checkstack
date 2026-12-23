import React from "react";
import { cn, StatusBadge, type PageHeaderStatus } from "@checkstack/ui";
import type { StatusOrNeutral } from "@checkstack/common";
import type { RunStatus } from "@checkstack/automation-common";

/**
 * Colorblind-safe status for a run. Only the terminal health outcomes map to
 * up/down; in-flight and neutral lifecycle states (`pending`, `running`,
 * `cancelled`, `skipped`) read as `nodata` so color is never the sole carrier
 * of a "good vs bad" signal.
 */
export const RUN_STATUS_KIND: Record<RunStatus, StatusOrNeutral> = {
  pending: "nodata",
  running: "nodata",
  waiting: "degraded",
  success: "up",
  failed: "down",
  cancelled: "nodata",
  skipped: "nodata",
};

/**
 * Multi-encoded run-status pill: a tinted chip carrying a status dot plus the
 * run status word. The visible label keeps the raw `run.status` value so it
 * matches the status filter buttons one-to-one.
 */
export const RunStatusPill: React.FC<{
  status: RunStatus;
  className?: string;
}> = ({ status, className }) => (
  <StatusBadge
    status={RUN_STATUS_KIND[status]}
    className={cn("capitalize", className)}
    size="sm"
    label={status === "cancelled" ? "canceled" : status}
  />
);

/** The status of a run for its page header. */
export function runPageStatus({ status }: { status: RunStatus }): PageHeaderStatus {
  const word = status === "cancelled" ? "canceled" : status;
  return {
    kind: RUN_STATUS_KIND[status],
    label: `${word.charAt(0).toUpperCase()}${word.slice(1)}`,
  };
}
