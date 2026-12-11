import type { CollectorRegistry } from "@checkstack/backend-api";
import type {
  CollectorConfigEntry,
  HealthCheckRunResult,
  HealthCheckStatus,
} from "@checkstack/healthcheck-common";
import { postProcessCollectorResult, runMessage } from "./collector-post-process";

/**
 * Grade a RAW satellite result against the check's collector entries: the
 * SAME post-processing as the local executor (rules with contract labels,
 * capture before stripping, ephemeral stripping). Failed rules downgrade a
 * run the satellite reported healthy to their worst severity; a satellite
 * transport error stays unhealthy.
 *
 * Shared by satellite ingest (entries from the stored check) and "Test now"
 * on a satellite location (entries from the draft), so both grade alike.
 */
export function gradeSatelliteResult({
  status: reportedStatus,
  result,
  entries,
  collectorRegistry,
}: {
  status: HealthCheckStatus;
  result: HealthCheckRunResult | undefined;
  entries: ReadonlyArray<CollectorConfigEntry>;
  collectorRegistry: CollectorRegistry;
}): { status: HealthCheckStatus; resultRecord: Record<string, unknown> } {
  const resultRecord: Record<string, unknown> = result ? { ...result } : {};
  let status = reportedStatus;

  const metadata = resultRecord.metadata as Record<string, unknown> | undefined;
  const collectorsMeta = metadata?.collectors as
    | Record<string, Record<string, unknown>>
    | undefined;
  if (!collectorsMeta || Object.keys(collectorsMeta).length === 0) {
    return { status, resultRecord };
  }

  let runVerdict: "healthy" | "degraded" | "unhealthy" = "healthy";
  let firstFailure: string | undefined;
  const nextCollectorsMeta: Record<string, Record<string, unknown>> = {
    ...collectorsMeta,
  };
  for (const entry of entries) {
    const entryResult = nextCollectorsMeta[entry.id];
    if (!entryResult || typeof entryResult !== "object") continue;
    // A transport error on the satellite: unhealthy, rules not graded.
    if (typeof entryResult._collectorError === "string") {
      runVerdict = "unhealthy";
      continue;
    }
    const processed = postProcessCollectorResult({
      entry,
      registered: collectorRegistry.getCollector(entry.collectorId),
      result: entryResult,
    });
    nextCollectorsMeta[entry.id] = processed.stored;
    if (
      processed.verdict !== "healthy" &&
      (runVerdict === "healthy" ||
        (runVerdict === "degraded" && processed.verdict === "unhealthy"))
    ) {
      runVerdict = processed.verdict;
      firstFailure = processed.failureMessage;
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
  return { status, resultRecord };
}
