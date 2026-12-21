import type { SystemFailingItem } from "@checkstack/catalog-common";

const KIND_LABELS: Record<SystemFailingItem["kind"], string> = {
  check: "Health check",
  slo: "SLO",
  anomaly: "Anomaly",
  dependency: "Dependency",
  stream: "Signal",
};

/** The word that prefixes a failing item so its name is not read as a bare number. */
export function failingKindLabel({
  kind,
}: {
  kind: SystemFailingItem["kind"];
}): string {
  return KIND_LABELS[kind];
}

/** Tooltip for a tab shortcut count: "1 of 2 need attention" / "2 in total". */
export function tabCountTitle({
  total,
  problems,
}: {
  total?: number;
  problems?: number;
}): string {
  if (problems !== undefined && problems > 0) {
    return total === undefined
      ? `${problems} need attention`
      : `${problems} of ${total} need attention`;
  }
  if (total === undefined) return "";
  return total === 1 ? "1 in total" : `${total} in total`;
}
