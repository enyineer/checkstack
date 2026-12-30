import type { TimeRange } from "@checkstack/common";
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

export type DetectedView = "open" | "early" | "suppressed" | "history";

/**
 * The views of the Detected tab. Name, sentence and empty state stand together,
 * so a view cannot be described as something it does not list. The ids are in
 * links and bookmarks (`?view=early`) and stay as they are.
 */
export const DETECTED_VIEWS: ReadonlyArray<{
  id: DetectedView;
  label: string;
  /** What the view lists. History adds its dates. */
  description: string;
  emptyTitle: string;
}> = [
  {
    id: "open",
    label: "Open",
    description: "Confirmed anomalies that are still going on.",
    emptyTitle: "No open anomalies",
  },
  {
    id: "early",
    label: "Possible",
    description:
      "Unusual values that are not confirmed yet. Nobody is notified until they stay unusual.",
    emptyTitle: "No possible anomalies",
  },
  {
    id: "suppressed",
    label: "Ignored",
    description: "Anomalies someone chose to ignore. They come back when the value changes again.",
    emptyTitle: "No ignored anomalies",
  },
  {
    id: "history",
    label: "History",
    description: "Every anomaly that started in the chosen period, also those that are over.",
    emptyTitle: "No anomalies in this period",
  },
];

/** The table row of a view. */
export function detectedView({ view }: { view: DetectedView }): (typeof DETECTED_VIEWS)[number] {
  return DETECTED_VIEWS.find(({ id }) => id === view) ?? DETECTED_VIEWS[0];
}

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
/**
 * What makes a list another list: paging starts again when it changes. The
 * time range counts by its expressions, not the instants they resolve to.
 */
export function anomalyFilterKey({
  view,
  systemId,
  environmentId,
  timeRange,
}: {
  view: DetectedView;
  systemId: string | undefined;
  environmentId: string | undefined;
  timeRange: TimeRange;
}): string {
  const range = view === "history" ? `${timeRange.from}/${timeRange.to}` : "";
  return [view, systemId ?? "", environmentId ?? "", range].join("|");
}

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
        states: ["anomaly"],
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
  if (view === "open") return counts.active;
  if (view === "early") return counts.suspicious;
  if (view === "suppressed") return counts.suppressed;
  return undefined;
}

/** "2.4 times higher than usual", or `undefined` where a ratio says nothing. */
export function describeFactor({
  anomaly,
}: {
  anomaly: Pick<AnomalyDto, "observedValue" | "baselineValue" | "kind">;
}): string | undefined {
  const observed = Number(anomaly.observedValue);
  const usual = anomaly.baselineValue;
  if (anomaly.kind !== "spike" || usual === null || usual <= 0) return undefined;
  if (anomaly.observedValue === "" || !Number.isFinite(observed) || observed <= 0) return undefined;
  const factor = observed > usual ? observed / usual : usual / observed;
  const rounded = Number(factor.toFixed(1));
  if (rounded <= 1) return undefined;
  return `${rounded} times ${observed > usual ? "higher" : "lower"} than usual`;
}

/** The word shown for an anomaly's state (ignored wins). */
export function anomalyStateWord({
  anomaly,
}: {
  anomaly: Pick<AnomalyDto, "state" | "suppressedAt">;
}): string {
  if (anomaly.suppressedAt !== null && anomaly.state !== "recovered") {
    return "Ignored";
  }
  switch (anomaly.state) {
    case "anomaly": {
      return "Confirmed";
    }
    case "suspicious": {
      return "Possible";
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
    return "Choose Ignore on an open anomaly and it moves here.";
  }
  if (view === "history") {
    return "Nothing started in this time range. Pick a longer period in the top bar to look further back.";
  }
  if (!hasChecks && scope === "all") {
    return "Anomaly detection learns from health check results. Create a health check and anomalies show here once it has history.";
  }
  if (view === "early") {
    return "Unusual values show here until they are confirmed or back to normal.";
  }
  return "Every result is within its usual range. Checkstack learns what is usual from past health check results.";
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
