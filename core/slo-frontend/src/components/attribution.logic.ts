import { dependencyLabel, formatDowntimeMinutes } from "./sloDisplay.logic";

/** One entry of `SloStatus.attribution`: downtime by who caused it. */
export interface AttributionEntry {
  sourceType: "self" | "upstream";
  systemId?: string;
  minutes: number;
}

export interface AttributionView {
  /** Widths in percent of the bar; together never more than 100. */
  ownPercent: number;
  dependencyPercent: number;
  leftPercent: number;
  /** Where the allowed downtime ends, in percent of the bar; null = not used up. */
  usedUpAtPercent: number | null;
  ownText: string;
  /** Null when no dependency was down. */
  dependencyText: string | null;
  /** "12 min left" / "1 h 17 min more than allowed". */
  balanceText: string;
  /** Per dependency, the longest first. */
  dependencies: Array<{ key: string; name: string; text: string }>;
}

/**
 * The bar "What used up the allowed downtime". It is as long as the larger of
 * the allowed and the used downtime, so nothing that was used is ever cut off:
 * an overspent SLO shows every part and marks where the allowed time ended.
 * Downtime of a dependency is left out of the bar when the SLO ignores it.
 */
export function buildAttributionView({
  attribution,
  allowedMinutes,
  countsDependencies,
  neverCounted = [],
  systemNames,
}: {
  attribution: readonly AttributionEntry[];
  allowedMinutes: number;
  /** False when the SLO ignores downtime caused by a dependency. */
  countsDependencies: boolean;
  /** Dependencies whose downtime never counts, by system id. */
  neverCounted?: readonly string[];
  systemNames: ReadonlyMap<string, string>;
}): AttributionView {
  const sum = (entries: readonly AttributionEntry[]) =>
    entries.reduce((total, entry) => total + entry.minutes, 0);
  const counts = (entry: AttributionEntry) =>
    countsDependencies && !(entry.systemId && neverCounted.includes(entry.systemId));
  const upstream = attribution.filter((entry) => entry.sourceType === "upstream");
  const own = sum(attribution.filter((entry) => entry.sourceType === "self"));
  const dependency = sum(upstream);
  const counted = sum(upstream.filter((entry) => counts(entry)));
  const ignored = dependency - counted;
  const ignoredText =
    counted > 0
      ? `, ${formatDowntimeMinutes({ minutes: ignored })} of it does not count`
      : ", does not count";
  const used = own + counted;
  const length = Math.max(allowedMinutes, used);
  const percent = (minutes: number) => (length > 0 ? (minutes / length) * 100 : 0);
  const over = used - allowedMinutes;

  return {
    ownPercent: percent(own),
    dependencyPercent: percent(counted),
    leftPercent: percent(length - used),
    usedUpAtPercent: over > 0 ? percent(allowedMinutes) : null,
    ownText: `This system: ${formatDowntimeMinutes({ minutes: own })}`,
    dependencyText:
      dependency > 0
        ? `Dependencies: ${formatDowntimeMinutes({ minutes: dependency })}${ignored > 0 ? ignoredText : ""}`
        : null,
    balanceText:
      over > 0
        ? `${formatDowntimeMinutes({ minutes: over })} more than allowed`
        : `${formatDowntimeMinutes({ minutes: -over })} left`,
    dependencies: upstream
      .toSorted((a, b) => b.minutes - a.minutes)
      .map((entry, index) => ({
        key: entry.systemId ?? `unknown-${index}`,
        name: dependencyLabel({ systemId: entry.systemId, systemNames }),
        text: formatDowntimeMinutes({ minutes: entry.minutes }),
      })),
  };
}
