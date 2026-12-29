import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { describeTransportFailure } from "@checkstack/backend-api";
import {
  COLLECTOR_ERROR_KEY,
  collectorErrorOf,
  gradeCheckItem,
  stripEphemeralFields,
  worseCheckItemVerdict,
  type CollectorConfigEntry,
  type HealthCheckRunResult,
  type HealthCheckStatus,
} from "@checkstack/healthcheck-common";
import { maskSecretsDeep } from "@checkstack/secrets-common";
import { postProcessCollectorResult, runMessage } from "./collector-post-process";

/**
 * Grade a RAW satellite result against the check's collector entries: the
 * SAME post-processing as the local executor (rules with contract labels,
 * secret masking, capture before stripping, ephemeral stripping). Failed rules
 * downgrade a run the satellite reported healthy to their worst severity; a
 * satellite transport error stays unhealthy.
 *
 * Shared by satellite ingest (entries from the stored check) and "Test now"
 * on a satellite location (entries from the draft), so both grade alike.
 *
 * `secretValues` are the secret values the core delivers to the satellite for
 * this check (config secrets and `secretEnv`). The satellite never masks, so
 * this is where a target that echoes a credential back gets it masked: in the
 * captures (through {@link postProcessCollectorResult}, exactly like a local
 * run) and in every other field of the stored result.
 */
export function gradeSatelliteResult({
  status: reportedStatus,
  result,
  entries,
  collectorRegistry,
  secretValues,
}: {
  status: HealthCheckStatus;
  result: HealthCheckRunResult | undefined;
  entries: ReadonlyArray<CollectorConfigEntry>;
  collectorRegistry: CollectorRegistry;
  secretValues: ReadonlySet<string>;
}): { status: HealthCheckStatus; resultRecord: Record<string, unknown> } {
  const resultRecord: Record<string, unknown> = result ? { ...result } : {};
  let status = reportedStatus;
  // Mask the whole record too (the satellite's own message, a
  // `_collectorError` quoting a URL with an inline token, ...), matching the
  // local run's `maskRunValue` over the whole result.
  const masked = (): Record<string, unknown> =>
    maskSecretsDeep({ value: resultRecord, values: secretValues }) as Record<
      string,
      unknown
    >;

  const metadata = resultRecord.metadata as Record<string, unknown> | undefined;
  const collectorsMeta = metadata?.collectors as
    | Record<string, Record<string, unknown>>
    | undefined;
  if (!collectorsMeta || Object.keys(collectorsMeta).length === 0) {
    return { status, resultRecord: masked() };
  }

  let runVerdict: "healthy" | "degraded" | "unhealthy" = "healthy";
  let firstFailure: string | undefined;
  const nextCollectorsMeta: Record<string, Record<string, unknown>> = {
    ...collectorsMeta,
  };
  for (const entry of entries) {
    const entryResult = nextCollectorsMeta[entry.id];
    if (!entryResult || typeof entryResult !== "object") continue;
    // The ONE item grading (shared with the local executor and Test now):
    // a satellite-side collector error is unhealthy, rules not graded.
    const grade = gradeCheckItem({
      collectorError: collectorErrorOf(entryResult),
      gradeRules: () =>
        postProcessCollectorResult({
          entry,
          registered: collectorRegistry.getCollector(entry.collectorId),
          result: entryResult,
          secretValues,
        }),
    });
    nextCollectorsMeta[entry.id] =
      grade.rules?.stored ??
      failedItemRecord({
        entry,
        entryResult,
        collectorRegistry,
        failureMessage: grade.failureMessage,
      });
    if (worseCheckItemVerdict(runVerdict, grade.verdict) !== runVerdict) {
      runVerdict = grade.verdict;
      firstFailure = grade.failureMessage;
    }
  }

  resultRecord.metadata = { ...metadata, collectors: nextCollectorsMeta };

  if (runVerdict !== "healthy" && status === "healthy") {
    status = runVerdict;
    resultRecord.status = status;
    resultRecord.message = runMessage({
      verdict: runVerdict,
      errorMessage: firstFailure,
      latencyMs: 0,
    });
  }
  return { status, resultRecord: masked() };
}

/**
 * What is stored of an item whose probe could not complete: its partial result
 * without the raw fields that are never stored, and the failure, as a local run
 * records it. Nothing of the partial result when the check type is unknown
 * here: there is then no telling which fields are raw.
 */
function failedItemRecord({
  entry,
  entryResult,
  collectorRegistry,
  failureMessage,
}: {
  entry: CollectorConfigEntry;
  entryResult: Record<string, unknown>;
  collectorRegistry: CollectorRegistry;
  failureMessage: string | undefined;
}): Record<string, unknown> {
  const schema = collectorRegistry.getCollector(entry.collectorId)?.collector
    .result.schema;
  return {
    ...(schema ? stripEphemeralFields(entryResult, schema) : {}),
    _collectorId: entry.collectorId,
    [COLLECTOR_ERROR_KEY]: collectorErrorOf(entryResult),
    _transport:
      entryResult._transport ??
      describeTransportFailure(new Error(failureMessage ?? "no result")),
  };
}
