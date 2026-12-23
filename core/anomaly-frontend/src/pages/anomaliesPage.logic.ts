import { formatDuration } from "@checkstack/common";
import { fieldUnitOf } from "@checkstack/anomaly-common";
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

/** A value as an operator reads it: durations as "5.8 s", other units appended. */
function formatDeviationValue({
  fieldPath,
  value,
}: {
  fieldPath: string;
  value: string | number;
}): string {
  const numeric = typeof value === "number" ? value : Number(value);
  if (value === "" || !Number.isFinite(numeric)) return String(value);
  const unit = fieldUnitOf({ fieldPath });
  if (unit === "ms") return formatDuration({ ms: numeric, fractional: true });
  if (unit === "s") {
    return formatDuration({ ms: numeric * 1000, fractional: true });
  }
  const text = formatNumber({ raw: String(numeric) });
  return unit ? `${text} ${unit}` : text;
}

/** "5.8 s, usually 2.4 s (2.4x higher)" style text for one anomaly. */
export function describeDeviation({
  anomaly,
  fieldPath,
}: {
  anomaly: Pick<
    AnomalyDto,
    "observedValue" | "baselineValue" | "deviation" | "kind" | "direction"
  >;
  fieldPath: string;
}): string {
  const observed = formatDeviationValue({
    fieldPath,
    value: anomaly.observedValue,
  });
  if (anomaly.baselineValue === null) return observed;
  const baseline = formatDeviationValue({
    fieldPath,
    value: anomaly.baselineValue,
  });
  const observedNumber = Number(anomaly.observedValue);
  const factor =
    anomaly.kind === "spike" &&
    anomaly.baselineValue > 0 &&
    Number.isFinite(observedNumber) &&
    observedNumber > 0
      ? anomaly.direction === "below"
        ? `${(anomaly.baselineValue / observedNumber).toFixed(1)}x lower`
        : `${(observedNumber / anomaly.baselineValue).toFixed(1)}x higher`
      : "";
  return `${observed}, usually ${baseline}${factor ? ` (${factor})` : ""}`;
}

/** Tooltip text for the sigma value ("3.1 standard deviations above normal"). */
export function describeDeviationDetail({
  anomaly,
}: {
  anomaly: Pick<AnomalyDto, "deviation" | "kind" | "direction">;
}): string | undefined {
  if (anomaly.kind !== "spike" || !Number.isFinite(anomaly.deviation)) {
    return undefined;
  }
  const amount = Math.abs(anomaly.deviation).toFixed(1);
  const side = anomaly.direction === "below" ? "below" : "above";
  return `${amount} standard deviations ${side} normal`;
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

/**
 * The sentence under an empty anomaly list. With no health checks at all the
 * list is empty because nothing is being watched yet, which must not read as
 * an all-clear.
 */
export function emptyDescription({
  view,
  scope,
  hasChecks,
}: {
  view: DetectedView;
  scope: "all" | "visible";
  hasChecks: boolean;
}): string {
  if (view === "suppressed") {
    return "Suppress an anomaly from the Open list to hide it here.";
  }
  if (view === "history") {
    return "Nothing started in this time range. Pick a longer period in the top bar to look further back.";
  }
  if (!hasChecks && scope === "all") {
    return "Anomaly detection learns from health check results. Create a health check and anomalies show here once it has history.";
  }
  if (view === "early") {
    return "Unusual readings show here until they are confirmed or go back to normal.";
  }
  return "Nothing is out of the ordinary right now. Anomaly detection compares each health check result with its learned baseline.";
}

/**
 * The Monitors landing card line. Anomalies are learned from health check
 * history, so with no health checks the card says so instead of "No open
 * anomalies".
 */
export function anomalyLandingLine({
  open,
  checkCount,
}: {
  open: number;
  checkCount: number | undefined;
}): { text: string; tone: "degraded" | "neutral" } {
  if (open > 0) {
    return { text: `${open} open ${open === 1 ? "anomaly" : "anomalies"}`, tone: "degraded" };
  }
  if (checkCount === 0) return { text: "Not set up yet", tone: "neutral" };
  return { text: "No open anomalies", tone: "neutral" };
}
