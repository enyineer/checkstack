/**
 * Pure logic of the runs viewer: which collector each stored entry is, a
 * run's verdict (transport failure included), its deciding rule, the
 * failing-rule filter options, the "last healthy run at the same location"
 * compare default, and the location x time strip. See
 * `run-viewer.logic.test.ts`. The verdict and failing-rule FILTERS run on the
 * server (`getDetailedHistory`'s `verdictFilter` / `failingRuleKey`, SQL in
 * healthcheck-backend `run-verdict-filters.ts`, which mirrors
 * `isTransportFailure` and `runFailingRules` here).
 */
import {
  collectorErrorOf,
  explainRun,
  type CollectorDto,
  type EnvelopeCollectorInfo,
  type HealthCheckStatus,
  type RunExplanation,
  UNKNOWN_ITEM_LABEL,
} from "@checkstack/healthcheck-common";
import type { HealthDisplayKind } from "./healthcheckDisplay.logic";
import { RESULT_VERDICT_WORD, type ResultVerdict } from "@checkstack/common";

/** The run fields this module reads (a history row or a full run). */
export interface ViewerRun {
  id: string;
  status: HealthCheckStatus;
  timestamp: Date;
  sourceId?: string;
  sourceLabel?: string;
  environmentId?: string;
  result?: Record<string, unknown>;
  /**
   * The server's explanation (item names, rules in field labels). Preferred
   * over reading `result` whenever present; `result` is the fallback for a
   * row that came without it.
   */
  explanation?: RunExplanation;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function metadataOf(result: Record<string, unknown> | undefined): Record<string, unknown> {
  const metadata = result?.metadata;
  return isRecord(metadata) ? metadata : {};
}

function collectorEntries(
  result: Record<string, unknown> | undefined,
): Array<[string, Record<string, unknown>]> {
  const collectors = metadataOf(result).collectors;
  if (!isRecord(collectors)) return [];
  return Object.entries(collectors).flatMap(([id, value]) =>
    isRecord(value) ? [[id, value] as [string, Record<string, unknown>]] : [],
  );
}

/**
 * Collector info for the envelope builder: each stored entry's collector
 * (from its `_collectorId`), its display name and result contract.
 */
export function collectorInfosForRun({
  result,
  collectors,
  explanation,
}: {
  result: Record<string, unknown> | undefined;
  collectors: ReadonlyArray<CollectorDto>;
  /** The server's explanation: its item names win over the collector label. */
  explanation?: RunExplanation;
}): EnvelopeCollectorInfo[] {
  const byId = new Map(collectors.map((collector) => [collector.id, collector]));
  const items = explanation?.items ?? [];
  const named = new Map(items.map((item, order) => [item.entryId, { ...item, order }]));
  return collectorEntries(result).map(([entryId, stored]) => {
    const collectorId = typeof stored._collectorId === "string" ? stored._collectorId : undefined;
    const collector = collectorId ? byId.get(collectorId) : undefined;
    const item = named.get(entryId);
    return {
      entryId,
      label: collector?.displayName ?? UNKNOWN_ITEM_LABEL,
      ...(collectorId ? { collectorId } : {}),
      ...(item ? { instanceLabel: item.label, order: item.order } : {}),
      ...(item?.fields ? { fields: item.fields } : {}),
      ...(item?.error ? { error: { text: item.error, ...(item.errorPart ? { part: item.errorPart } : {}) } } : {}),
      ...(collector?.result ? { contract: collector.result } : {}),
    };
  });
}

/** The viewer kind (custom result viewer id) of each collector entry. */
export function viewerKindsForRun({
  result,
  collectors,
}: {
  result: Record<string, unknown> | undefined;
  collectors: ReadonlyArray<CollectorDto>;
}): Map<string, string> {
  const byId = new Map(collectors.map((collector) => [collector.id, collector]));
  const kinds = new Map<string, string>();
  for (const [entryId, stored] of collectorEntries(result)) {
    const collectorId = typeof stored._collectorId === "string" ? stored._collectorId : undefined;
    const viewer = collectorId ? byId.get(collectorId)?.result?.viewer : undefined;
    if (viewer) kinds.set(entryId, viewer);
  }
  return kinds;
}

/** Whether the run failed in transport (the probe could not complete). */
export function isTransportFailure(run: Pick<ViewerRun, "status" | "result">): boolean {
  if (run.status === "healthy") return false;
  const metadata = metadataOf(run.result);
  if (isRecord(metadata.transport)) return true;
  if (metadata.connected === false) return true;
  return collectorEntries(run.result).some(
    ([, stored]) => collectorErrorOf(stored) !== undefined,
  );
}

/** A run's verdict in the viewer's vocabulary. */
export function runVerdict(run: Pick<ViewerRun, "status" | "result">): ResultVerdict {
  if (isTransportFailure(run)) return "transportFailure";
  if (run.status === "healthy") return "passed";
  return run.status === "degraded" ? "degraded" : "failed";
}

const VERDICT_KIND: Record<ResultVerdict, HealthDisplayKind> = {
  passed: "up",
  degraded: "degraded",
  failed: "down",
  transportFailure: "down",
  error: "down",
};

/** A row's status glyph and word ("Failed", "Could not complete"), as on the run's own page. */
export function runOutcome(run: Pick<ViewerRun, "status" | "result">): {
  verdict: ResultVerdict;
  status: HealthDisplayKind;
  word: string;
} {
  const verdict = runVerdict(run);
  return { verdict, status: VERDICT_KIND[verdict], word: RESULT_VERDICT_WORD[verdict] };
}

/** One failing rule of a run, identified across runs by its semantic key. */
export interface FailingRule {
  /** Stable across runs: the outcome's `key` (field, path, operator, value). */
  key: string;
  /** What the rule says / why it failed, for a list row and the filter. */
  text: string;
}

/**
 * Why the run ended as it did: the server's explanation, else the same builder
 * over the stored result (a row that came without one).
 */
function explanationOf(run: Pick<ViewerRun, "result" | "explanation">): RunExplanation | undefined {
  return run.explanation ?? (run.result ? explainRun({ run: run.result }) : undefined);
}

/**
 * The failing rules of a run for the rule filter. `text` is the rule as
 * configured, so one rule reads alike across runs.
 */
export function runFailingRules(run: Pick<ViewerRun, "result" | "explanation">): FailingRule[] {
  return (explanationOf(run)?.rules ?? [])
    .filter((rule) => rule.deciding || rule.state === "fail" || rule.state === "error")
    .map((rule) => ({
      key: rule.key,
      text: `${rule.where}: ${rule.rule}`,
    }));
}

/** Why a run did not pass, in one line; `undefined` for a passing run and for a row without its result. */
export function runReason(
  run: Pick<ViewerRun, "status" | "result" | "explanation">,
): string | undefined {
  return run.status === "healthy" ? undefined : explanationOf(run)?.headline;
}

/** The failing rules seen on a loaded page, for the rule filter's options. */
export function ruleFilterOptions(
  runs: ReadonlyArray<ViewerRun>,
): Array<{ key: string; text: string; count: number }> {
  const byKey = new Map<string, { key: string; text: string; count: number }>();
  for (const run of runs) {
    const seen = new Set<string>();
    for (const rule of runFailingRules(run)) {
      if (seen.has(rule.key)) continue;
      seen.add(rule.key);
      const entry = byKey.get(rule.key) ?? { key: rule.key, text: rule.text, count: 0 };
      entry.count += 1;
      byKey.set(rule.key, entry);
    }
  }
  return [...byKey.values()].toSorted((a, b) => b.count - a.count);
}

/** Location key of a run: the satellite id, or "local" for the core. */
export function locationKeyOf(run: Pick<ViewerRun, "sourceId">): string {
  return run.sourceId ?? "local";
}

/**
 * The compare default: the newest healthy run OLDER than `run`, at the same
 * location (and environment). Runs are any order.
 */
export function findLastHealthyRun<T extends ViewerRun>({
  runs,
  run,
}: {
  runs: ReadonlyArray<T>;
  run: ViewerRun;
}): T | undefined {
  let best: T | undefined;
  for (const candidate of runs) {
    if (candidate.id === run.id || candidate.status !== "healthy") continue;
    if (locationKeyOf(candidate) !== locationKeyOf(run)) continue;
    if ((candidate.environmentId ?? null) !== (run.environmentId ?? null)) continue;
    if (candidate.timestamp.getTime() >= run.timestamp.getTime()) continue;
    if (!best || candidate.timestamp.getTime() > best.timestamp.getTime()) best = candidate;
  }
  return best;
}

/** One cell of the location x time strip. */
export interface StripCell {
  runId: string;
  verdict: ResultVerdict;
  timestamp: Date;
}

/** One row of the strip: a location and its runs, oldest first. */
export interface StripRow {
  locationKey: string;
  label: string;
  cells: StripCell[];
  /** Whether the newest run at this location is not passing. */
  failingNow: boolean;
}

/**
 * Build the location x time strip from loaded runs: one row per location,
 * failing-now locations first, each row's cells oldest to newest (capped at
 * `maxCells` newest). A headline counts locations failing now.
 */
export function buildLocationStrip({
  runs,
  maxCells = 48,
}: {
  runs: ReadonlyArray<ViewerRun>;
  maxCells?: number;
}): { rows: StripRow[]; failingLocations: number } {
  const byLocation = new Map<string, { label: string; runs: ViewerRun[] }>();
  for (const run of runs) {
    const key = locationKeyOf(run);
    const entry = byLocation.get(key) ?? {
      label: run.sourceLabel ?? (key === "local" ? "Local" : key),
      runs: [],
    };
    entry.runs.push(run);
    byLocation.set(key, entry);
  }
  const rows: StripRow[] = [...byLocation.entries()].map(([locationKey, entry]) => {
    const sorted = entry.runs.toSorted((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    const cells = sorted.slice(-maxCells).map((run) => ({
      runId: run.id,
      verdict: runVerdict(run),
      timestamp: run.timestamp,
    }));
    const newest = cells.at(-1);
    return {
      locationKey,
      label: entry.label,
      cells,
      failingNow: newest !== undefined && newest.verdict !== "passed",
    };
  });
  rows.sort((a, b) => Number(b.failingNow) - Number(a.failingNow) || a.label.localeCompare(b.label));
  return { rows, failingLocations: rows.filter((row) => row.failingNow).length };
}
