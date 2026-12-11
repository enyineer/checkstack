import type { RegisteredCollector } from "@checkstack/backend-api";
import {
  stripEphemeralFields,
  type AssertionOutcome,
  type CollectorVerdictRecord,
} from "@checkstack/healthcheck-common";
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
 * The ONE post-processing step for a collector result that completed its
 * transport, shared by the local executor and satellite ingest so both store
 * the same shape:
 *
 * 1. evaluate the assertion set (labels from the result contract),
 * 2. capture the raw response BEFORE ephemeral fields are stripped,
 * 3. strip ephemeral fields,
 * 4. annotate `_assertions`, `_verdict`, `_assertionFailed`.
 */
export function postProcessCollectorResult({
  entry,
  registered,
  result,
}: {
  entry: { id: string; collectorId: string; assertions?: unknown };
  registered: RegisteredCollector | undefined;
  result: Record<string, unknown>;
}): PostProcessedCollector {
  const evaluation = evaluateCollectorAssertionOutcomes({
    assertions: entry.assertions,
    result,
    contract: registered?.collector.resultContract,
  });
  const outcomes: AssertionOutcome[] = evaluation.outcomes;
  const capture = registered
    ? buildCollectorCapture({ result, schema: registered.collector.result.schema })
    : undefined;
  const stripped = registered
    ? stripEphemeralFields(result, registered.collector.result.schema)
    : result;
  const stored: Record<string, unknown> = {
    ...stripped,
    _collectorId: entry.collectorId,
    _assertionFailed: evaluation.firstFailureMessage,
    ...(outcomes.length > 0
      ? { _assertions: outcomes, _verdict: evaluation.record }
      : {}),
    // Lifted out by `persistRunAndReact` into health_check_run_captures
    // before the run row is written; never stored on the run itself.
    ...(capture ? { [CAPTURE_KEY]: capture } : {}),
  };
  return {
    stored,
    verdict: evaluation.verdict,
    ...(evaluation.firstFailureMessage
      ? { failureMessage: evaluation.firstFailureMessage }
      : {}),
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
  if (verdict === "healthy") return `Completed in ${latencyMs}ms`;
  const prefix = verdict === "degraded" ? "Degraded" : "Check failed";
  return errorMessage ? `${prefix}: ${errorMessage}` : prefix;
}
