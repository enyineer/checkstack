import {
  statusKindOrUndefined,
  type AccessRule,
} from "@checkstack/common";
import type {
  SystemSignal,
  SystemSignalsMap,
} from "@checkstack/catalog-common";
import type { AnomalyState } from "./schema";
import { anomalyStateToKind } from "./status-kind";

/**
 * Stable source id under which anomaly issues are reported to triage (and so
 * the `system.issues` tool). MUST match the triage source's `sourceId`.
 */
export const ANOMALY_SIGNAL_SOURCE_ID = "anomaly";

/**
 * The minimal anomaly-row shape the signal deriver needs. The backend triage
 * source projects the service rows down to this before deriving signals.
 */
export interface AnomalySignalRow {
  systemId: string;
  configurationId: string;
  /**
   * Environment this anomaly belongs to. null = the env-less slice; optional so
   * callers predating per-env anomaly rows stay source-compatible. Carried
   * through so two envs of the same field remain distinct rows in the feed
   * (env-name resolution is done at the render layer, not in this pure,
   * dependency-free deriver).
   */
  environmentId?: string | null;
  fieldPath: string;
  /** ISO timestamp the anomaly started. */
  startedAt: string;
  /** Drives the signal tone and label. */
  state: AnomalyState;
}

/**
 * Per-state tone/label mapping. Only the two "problem" states surface a signal;
 * `recovered` rows produce nothing (and are filtered out by the deriver).
 */
const STATE_SIGNAL: Record<
  AnomalyState,
  { tone: SystemSignal["tone"]; label: string } | undefined
> = {
  anomaly: { tone: "warn", label: "Anomaly detected" },
  suspicious: { tone: "info", label: "Suspicious behaviour" },
  recovered: undefined,
};

/**
 * Pure, dependency-free deriver used by the backend triage source. Maps anomaly rows into a
 * {@link SystemSignalsMap}, emitting one signal per problem row (confirmed
 * anomalies as `warn`, suspicious rows as `info`). Recovered rows are skipped,
 * so only systems with a current problem appear in the result.
 *
 * The `href`/`accessRule` that deep-link a signal to the affected check's
 * history live in `@checkstack/healthcheck-common`. To keep this deriver free of
 * a healthcheck dependency, callers inject `buildHref` (resolves the history
 * route for a row) and `accessRule` (the rule gating that page). The backend
 * aggregator drops both fields anyway, so a backend caller may pass an
 * `href`-less builder; the frontend passes the resolved history route so its
 * output is unchanged.
 */
export const deriveAnomalySignals = ({
  rows,
  buildHref,
  accessRule,
}: {
  rows: AnomalySignalRow[];
  buildHref?: (row: AnomalySignalRow) => string | undefined;
  accessRule?: AccessRule;
}): SystemSignalsMap => {
  const result: SystemSignalsMap = {};

  for (const row of rows) {
    const mapping = STATE_SIGNAL[row.state];
    if (!mapping) continue;

    const signal: SystemSignal = {
      source: ANOMALY_SIGNAL_SOURCE_ID,
      tone: mapping.tone,
      status: statusKindOrUndefined(anomalyStateToKind({ state: row.state })),
      label: mapping.label,
      detail: row.fieldPath,
      href: buildHref?.(row),
      accessRule,
      since: new Date(row.startedAt).toISOString(),
      iconName: "ChartSpline",
    };
    (result[row.systemId] ??= []).push(signal);
  }

  return result;
};
