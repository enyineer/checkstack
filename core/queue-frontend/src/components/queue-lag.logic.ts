import type { LagSeverity } from "@checkstack/queue-common";

/** "Queue lag · 1,204 pending" (critical adds the word): the chip's text. */
export function queueLagChipText({
  pending,
  severity,
}: {
  pending: number;
  severity: LagSeverity;
}): string {
  const base = `Queue lag · ${pending.toLocaleString("en-US")} pending`;
  return severity === "critical" ? `${base} (critical)` : base;
}
