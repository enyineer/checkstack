/**
 * The ONE grading rule for a single check item (collector entry), shared by
 * the run executor (local and satellite ingest) and the editor's "Test now"
 * live re-grade, so a test can never say "Passed" for something a real run
 * fails:
 *
 * 1. The item could not complete (the collector threw or returned an
 *    `error`, e.g. a script that returned `success: false`, threw, or did not
 *    compile): `unhealthy`, its rules are NOT graded, and the item's error is
 *    the one-line why.
 * 2. Otherwise its rules decide (`healthy` without rules).
 *
 * See `check-item-grade.test.ts`.
 */

/** A check item's verdict (the same three states as a run). */
export type CheckItemVerdict = "healthy" | "degraded" | "unhealthy";

/** Stored-result key that carries a collector's error on a run. */
export const COLLECTOR_ERROR_KEY = "_collectorError";

/** The collector error recorded on a stored collector result, if any. */
export function collectorErrorOf(stored: unknown): string | undefined {
  if (typeof stored !== "object" || stored === null) return undefined;
  const value = (stored as Record<string, unknown>)[COLLECTOR_ERROR_KEY];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export interface CheckItemGrade<TRules> {
  verdict: CheckItemVerdict;
  /** One-line why when not healthy. */
  failureMessage?: string;
  /** The rule grading, when the item completed and its rules were graded. */
  rules?: TRules;
}

/** Grade one check item. `gradeRules` runs only when the item completed. */
export function gradeCheckItem<TRules extends { verdict: CheckItemVerdict; failureMessage?: string }>({
  collectorError,
  hasResult = true,
  gradeRules,
}: {
  /** The collector's error, when the item could not complete. */
  collectorError: string | undefined;
  /** False when the collector returned no result at all. */
  hasResult?: boolean;
  gradeRules: () => TRules;
}): CheckItemGrade<TRules> {
  if (collectorError !== undefined || !hasResult) {
    return {
      verdict: "unhealthy",
      failureMessage: collectorError ?? "Collector returned no result",
    };
  }
  const rules = gradeRules();
  return {
    verdict: rules.verdict,
    ...(rules.failureMessage ? { failureMessage: rules.failureMessage } : {}),
    rules,
  };
}

const RANK: Record<CheckItemVerdict, number> = {
  healthy: 0,
  degraded: 1,
  unhealthy: 2,
};

/** The worse of two verdicts (a run is its worst item). */
export function worseCheckItemVerdict(a: CheckItemVerdict, b: CheckItemVerdict): CheckItemVerdict {
  return RANK[b] > RANK[a] ? b : a;
}

/**
 * The rules that decide one check item, in evaluation order: the rules it
 * derives from its own settings (the checks of a multi-step request's steps),
 * then the rules somebody wrote. An item without written rules whose type
 * declares `defaultRulesWhenUnruled` (a push ping) is graded by the type's
 * default rules. The ONE place that decides this, for a real run, a test and
 * the editor's re-grade after a rule changed.
 */
export function decidingRules<TRule>({
  written,
  derived,
  defaults,
  defaultRulesWhenUnruled,
}: {
  written: ReadonlyArray<TRule>;
  derived: ReadonlyArray<TRule>;
  defaults: ReadonlyArray<TRule>;
  defaultRulesWhenUnruled: boolean;
}): { rules: ReadonlyArray<TRule>; derivedCount: number } {
  if (written.length === 0 && defaultRulesWhenUnruled) return { rules: defaults, derivedCount: 0 };
  return { rules: [...derived, ...written], derivedCount: derived.length };
}

/** The verdict of already graded top-level rules and groups: the worst severity that failed. */
export function verdictOfOutcomes({
  outcomes,
}: {
  outcomes: ReadonlyArray<{ state: "pass" | "fail" | "skipped" | "error"; severity?: "unhealthy" | "degraded" }>;
}): CheckItemVerdict {
  let verdict: CheckItemVerdict = "healthy";
  for (const { state, severity } of outcomes) {
    if (state === "fail" || state === "error") verdict = worseCheckItemVerdict(verdict, severity ?? "unhealthy");
  }
  return verdict;
}
