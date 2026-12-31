import type { TriageSeverity, TriageTone } from "./schemas";

/** Higher is worse. */
export const SEVERITY_RANK: Readonly<Record<TriageSeverity, number>> = {
  critical: 4,
  error: 3,
  warn: 2,
  info: 1,
};

/** The worse of two severities. */
export function worseSeverity({
  a,
  b,
}: {
  a: TriageSeverity;
  b: TriageSeverity;
}): TriageSeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

/** The legacy three-step tone of a severity (`critical` and `error` are both `error`). */
export function severityToTone({
  severity,
}: {
  severity: TriageSeverity;
}): TriageTone {
  return severity === "critical" ? "error" : severity;
}

/** The severity a legacy `SystemSignal` tone stands for. */
export function toneToSeverity({ tone }: { tone: TriageTone }): TriageSeverity {
  return tone;
}
