import type { LagSeverity } from "@checkstack/queue-common";
import { formatNumber } from "@checkstack/ui";

/** "Queue lag · 1,204 pending" (critical adds the word): the chip's text. */
export function queueLagChipText({
  pending,
  severity,
}: {
  pending: number;
  severity: LagSeverity;
}): string {
  const base = `Queue lag · ${formatNumber(pending)} pending`;
  return severity === "critical" ? `${base} (critical)` : base;
}
