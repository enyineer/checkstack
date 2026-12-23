import type { RegisteredCollector } from "@checkstack/healthcheck-backend-api";
import {
  stripEphemeralFields,
  type AssertionOutcome,
  type CollectorVerdictRecord,
} from "@checkstack/healthcheck-common";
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

/**
 * The entry's stored rules, preceded by the rules its collector derives from
 * its own config (`compileAssertions`, e.g. an HTTP flow's per-step checks).
 */
export function withCompiledAssertions({
  entry,
  registered,
  result,
}: {
  entry: { assertions?: unknown; config?: unknown };
  registered: RegisteredCollector | undefined;
  result: Record<string, unknown>;
}): unknown {
  const compile = registered?.collector.compileAssertions;
  if (!compile || entry.config === undefined) return entry.assertions;
  // The config goes through as stored: the collector reads what it needs (a
  // config saved under an older version is its to understand), not the core.
  const derived = compile.call(registered.collector, {
    config: entry.config,
    result,
  });
  if (derived.length === 0) return entry.assertions;
  return [
    ...derived,
    ...(Array.isArray(entry.assertions) ? entry.assertions : []),
  ];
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
  const unruled =
    !Array.isArray(entry.assertions) || entry.assertions.length === 0;
  const evaluation = evaluateCollectorAssertionOutcomes({
    assertions:
      unruled && registered?.collector.defaultRulesWhenUnruled
        ? registered.collector.resultContract.defaults
        : withCompiledAssertions({ entry, registered, result }),
    result,
    contract: registered?.collector.resultContract,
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
