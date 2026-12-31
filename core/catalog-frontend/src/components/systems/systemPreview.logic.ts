import type { SystemFailingItem } from "@checkstack/catalog-common";
import type { BannerFact } from "../system-hub/outageBanner.logic";

const KIND_LABELS: Record<SystemFailingItem["kind"], string> = {
  check: "Health check",
  slo: "SLO",
  anomaly: "Anomaly",
  dependency: "Dependency",
  stream: "Logs, metrics and traces",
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

/**
 * The facts above the "Failing" list: without the failing item itself and
 * without any fact the list already links to, so no reason is printed twice.
 */
export function previewFacts({
  facts,
  failing,
}: {
  facts: readonly BannerFact[];
  failing: readonly Pick<SystemFailingItem, "href">[];
}): BannerFact[] {
  const listed = new Set(failing.map((item) => item.href));
  return facts.filter(
    (fact) =>
      fact.id !== "failing" && !(fact.link && listed.has(fact.link.href)),
  );
}
