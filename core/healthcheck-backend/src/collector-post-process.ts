import type { RegisteredCollector } from "@checkstack/healthcheck-backend-api";
import {
  decidingRules,
  stripEphemeralFields,
  type AssertionOutcome,
  type CollectorVerdictRecord,
} from "@checkstack/healthcheck-common";
import { readAssertionSet, type AssertionSet, type RuleState } from "@checkstack/common";
import { maskSecretsDeep } from "@checkstack/secrets-common";
import { evaluateCollectorAssertionOutcomes } from "./collector-assertions";
import { buildCollectorCapture, type CollectorCapture } from "./run-capture";

/** Transient key the capture travels under until the run is persisted. */
export const CAPTURE_KEY = "_capture";

/** One collector entry's post-processed, storage-ready result. */
export interface PostProcessedCollector {
  /** The stored result: annotations + the non-ephemeral result fields. */
  stored: Record<string, unknown>;
  verdict: CollectorVerdictRecord["verdict"];
  /** Deciding failure message, when not healthy. */
  failureMessage?: string;
  /**
   * The raw response the run viewer shows (body capped at 64 KiB, headers
   * masked). Persisted only for failing runs and the last healthy run.
   */
  capture?: CollectorCapture;
}

/** The rules a collector derives from the entry's own config (`compileAssertions`, e.g. an HTTP flow's per-step checks). */
function derivedRules({
  entry,
  registered,
  result,
}: {
  entry: { config?: unknown };
  registered: RegisteredCollector | undefined;
  result: Record<string, unknown>;
}): ReadonlyArray<unknown> {
  const compile = registered?.collector.compileAssertions;
  if (!compile || entry.config === undefined) return [];
  // The config goes through as stored: the collector reads what it needs (a
  // config saved under an older version is its to understand), not the core.
  return compile.call(registered.collector, { config: entry.config, result });
}

/** The states the collector reports for its derived rules; never for a rule somebody wrote. */
function settledStates({
  entry,
  registered,
  result,
  derived,
}: {
  entry: { config?: unknown };
  registered: RegisteredCollector | undefined;
  result: Record<string, unknown>;
  derived: AssertionSet;
}): Record<string, RuleState> {
  if (derived.length === 0 || !registered?.collector.settledRuleStates) return {};
  const states = registered.collector.settledRuleStates({ config: entry.config, result });
  return Object.fromEntries(
    derived.flatMap(({ id }) => {
      const state = states[id];
      return state === undefined ? [] : [[id, state]];
    }),
  );
}

/**
 * The ONE post-processing step for a collector result that completed its
 * transport, shared by the local executor, satellite ingest and "Test now"
 * (both locations), so every path stores the same shape AND the same masking:
 *
 * 1. evaluate the assertion set on the RAW result (labels from the result
 *    contract),
 * 2. mask every resolved secret value of the run out of the result,
 * 3. capture the (masked) raw response BEFORE ephemeral fields are stripped,
 * 4. strip ephemeral fields,
 * 5. annotate `_assertions`, `_verdict`, `_assertionFailed` (masked too: a
 *    failure message can quote the value that failed).
 *
 * `secretValues` is REQUIRED so no caller can build a capture without deciding
 * which secrets it must not contain: a target that echoes a credential back
 * (httpbin-style `/anything`, an error page reflecting request headers) would
 * otherwise persist it in clear in `health_check_run_captures`. Masking runs
 * before the 64 KiB cap, so a secret straddling the cut is masked whole.
 */
export function postProcessCollectorResult({
  entry,
  registered,
  result,
  secretValues,
}: {
  entry: {
    id: string;
    collectorId: string;
    assertions?: unknown;
    /** The entry's stored config, read only for config-derived rules. */
    config?: unknown;
  };
  registered: RegisteredCollector | undefined;
  result: Record<string, unknown>;
  /** Every secret value resolved for this run (an empty set: none). */
  secretValues: ReadonlySet<string>;
}): PostProcessedCollector {
  const derived = readAssertionSet(derivedRules({ entry, registered, result }));
  const deciding = decidingRules<unknown>({
    written: Array.isArray(entry.assertions) ? entry.assertions : [],
    derived,
    defaults: registered?.collector.resultContract.defaults ?? [],
    defaultRulesWhenUnruled: registered?.collector.defaultRulesWhenUnruled ?? false,
  });
  const evaluation = evaluateCollectorAssertionOutcomes({
    assertions: deciding.rules,
    derivedCount: deciding.derivedCount,
    result,
    contract: registered?.collector.resultContract,
    settledStates: settledStates({ entry, registered, result, derived }),
  });
  const mask = <T>(value: T): T =>
    maskSecretsDeep({ value, values: secretValues }) as T;
  const maskedResult = mask(result);
  const outcomes: AssertionOutcome[] = mask(evaluation.outcomes);
  const failureMessage = evaluation.firstFailureMessage
    ? mask(evaluation.firstFailureMessage)
    : undefined;
  const capture = registered
    ? buildCollectorCapture({
        result: maskedResult,
        schema: registered.collector.result.schema,
      })
    : undefined;
  const stripped = registered
    ? stripEphemeralFields(maskedResult, registered.collector.result.schema)
    : maskedResult;
  const stored: Record<string, unknown> = {
    ...stripped,
    _collectorId: entry.collectorId,
    _assertionFailed: failureMessage,
    ...(outcomes.length > 0
      ? { _assertions: outcomes, _verdict: mask(evaluation.record) }
      : {}),
    // Lifted out by `persistRunAndReact` into health_check_run_captures
    // before the run row is written; never stored on the run itself.
    ...(capture ? { [CAPTURE_KEY]: capture } : {}),
  };
  return {
    stored,
    verdict: evaluation.verdict,
    ...(failureMessage ? { failureMessage } : {}),
    ...(capture ? { capture } : {}),
  };
}

/** The run's one-line message for a completed run. */
export function runMessage({
  verdict,
  errorMessage,
  latencyMs,
}: {
  verdict: "healthy" | "degraded" | "unhealthy";
  errorMessage?: string;
  latencyMs: number;
}): string {
  if (verdict === "healthy") return `Completed in ${latencyMs.toLocaleString("en-US")} ms`;
  const prefix = verdict === "degraded" ? "Degraded" : "Check failed";
  return errorMessage ? `${prefix}: ${errorMessage}` : prefix;
}
