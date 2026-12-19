import type {
  AnomalyCounts,
  AnomalyDto,
  ListAnomaliesPageInput,
} from "@checkstack/anomaly-common";

/** Tabs of the Anomalies page. */
export type AnomaliesTab = "detected" | "rules";

/** Read the tab from `?tab=` (anything unknown is the default tab). */
export function anomaliesTabFromSearch({
  search,
}: {
  search: URLSearchParams;
}): AnomaliesTab {
  return search.get("tab") === "rules" ? "rules" : "detected";
}

/**
 * Views of the Detected tab:
 *  - `open`: suspicious and confirmed anomalies that are not suppressed;
 *  - `early`: suspicious (not yet confirmed) readings only, the early signals
 *    Home counts; silent until they persist and become an anomaly;
 *  - `suppressed`: rows someone suppressed (until the metric changes);
 *  - `history`: every row, recovered ones included, that STARTED in the top
 *    bar's time range.
 */
export type DetectedView = "open" | "early" | "suppressed" | "history";

export const DETECTED_VIEWS: ReadonlyArray<{ id: DetectedView; label: string }> =
  [
    { id: "open", label: "Open" },
    { id: "early", label: "Early signals" },
    { id: "suppressed", label: "Suppressed" },
    { id: "history", label: "History" },
  ];

/** Read the Detected view from `?view=` (default `open`). */
export function detectedViewFromSearch({
  search,
}: {
  search: URLSearchParams;
}): DetectedView {
  const view = search.get("view");
  return view === "early" || view === "suppressed" || view === "history"
    ? view
    : "open";
}

/** Page size of the Detected table. */
export const ANOMALY_PAGE_SIZE = 50;

/**
 * The `listAnomaliesPage` input for a view. Only the history view applies the
 * time range: an open anomaly that started last week is still open work and
 * must not vanish because the top bar shows the last hour.
 */
export function anomalyPageInput({
  view,
  systemId,
  environmentId,
  range,
  cursor,
}: {
  view: DetectedView;
  systemId: string | undefined;
  environmentId: string | undefined;
  range: { start: Date; end: Date };
  cursor: string | undefined;
}): ListAnomaliesPageInput {
  const base: ListAnomaliesPageInput = {
    limit: ANOMALY_PAGE_SIZE,
    ...(systemId ? { systemIds: [systemId] } : {}),
    ...(environmentId ? { environmentId } : {}),
    ...(cursor ? { cursor } : {}),
  };
  switch (view) {
    case "open": {
      return {
        ...base,
        states: ["anomaly", "suspicious"],
        suppression: "active",
      };
    }
    case "early": {
      return { ...base, states: ["suspicious"], suppression: "active" };
    }
    case "suppressed": {
      return { ...base, suppression: "suppressed" };
    }
    case "history": {
      return { ...base, suppression: "all", startDate: range.start, endDate: range.end };
    }
  }
}

/** Count shown on a Detected view chip ("history" has no cheap count). */
export function detectedViewCount({
  view,
  counts,
}: {
  view: DetectedView;
  counts: AnomalyCounts | undefined;
}): number | undefined {
  if (!counts) return undefined;
  if (view === "open") return counts.active + counts.suspicious;
  if (view === "early") return counts.suspicious;
  if (view === "suppressed") return counts.suppressed;
  return undefined;
}

/** "412 against a 300 baseline (+4.1σ)" style text for one anomaly. */
export function describeDeviation({
  anomaly,
}: {
  anomaly: Pick<
    AnomalyDto,
    "observedValue" | "baselineValue" | "deviation" | "kind" | "direction"
  >;
}): string {
  const observed = formatNumber({ raw: anomaly.observedValue });
  if (anomaly.baselineValue === null) return observed;
  const baseline = formatNumber({ raw: String(anomaly.baselineValue) });
  const sign = anomaly.direction === "below" ? "-" : "+";
  const sigma =
    anomaly.kind === "spike" && Number.isFinite(anomaly.deviation)
      ? ` (${sign}${Math.abs(anomaly.deviation).toFixed(1)}σ)`
      : "";
  return `${observed} against a ${baseline} baseline${sigma}`;
}

function formatNumber({ raw }: { raw: string }): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  return Math.abs(value) >= 100
    ? String(Math.round(value))
    : String(Number(value.toFixed(2)));
}

/** The word shown for an anomaly's state (suppression wins). */
export function anomalyStateWord({
  anomaly,
}: {
  anomaly: Pick<AnomalyDto, "state" | "suppressedAt">;
}): string {
  if (anomaly.suppressedAt !== null && anomaly.state !== "recovered") {
    return "Suppressed";
  }
  switch (anomaly.state) {
    case "anomaly": {
      return "Confirmed";
    }
    case "suspicious": {
      return "Suspicious";
    }
    case "recovered": {
      return "Recovered";
    }
  }
}
