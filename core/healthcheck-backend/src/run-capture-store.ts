import {
  CollectorCaptureSchema,
  type HealthCheckStatus,
  type RunCaptures,
} from "@checkstack/healthcheck-common";
import { and, eq, isNull, ne, type SQL } from "drizzle-orm";
import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { CAPTURE_KEY } from "./collector-post-process";
import * as schema from "./schema";
import { healthCheckRunCaptures } from "./schema";

type Db = ScopedQueryRunner<typeof schema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Split a run result into the row to store and its captures. Every
 * collector's transient `_capture` is REMOVED from the returned result, so a
 * run row never carries a raw body; well-formed captures are returned keyed by
 * collector entry id. A malformed capture (e.g. a forged one in a satellite
 * payload) is dropped.
 */
export function liftRunCaptures(result: Record<string, unknown>): {
  result: Record<string, unknown>;
  captures: RunCaptures | undefined;
} {
  const metadata = result.metadata;
  if (!isRecord(metadata) || !isRecord(metadata.collectors)) {
    return { result, captures: undefined };
  }
  const captures: RunCaptures = {};
  const collectors: Record<string, unknown> = {};
  let lifted = false;
  for (const [entryId, entry] of Object.entries(metadata.collectors)) {
    if (!isRecord(entry) || !(CAPTURE_KEY in entry)) {
      collectors[entryId] = entry;
      continue;
    }
    lifted = true;
    const { [CAPTURE_KEY]: raw, ...rest } = entry;
    collectors[entryId] = rest;
    const parsed = CollectorCaptureSchema.safeParse(raw);
    if (parsed.success && parsed.data.sections.length > 0) {
      captures[entryId] = parsed.data;
    }
  }
  if (!lifted) return { result, captures: undefined };
  return {
    result: { ...result, metadata: { ...metadata, collectors } },
    captures: Object.keys(captures).length > 0 ? captures : undefined,
  };
}

/** A capture is kept for every failing run, and for the latest healthy one. */
export function isHealthyCapture(status: HealthCheckStatus): boolean {
  return status === "healthy";
}

/** SQL equality that treats NULL as a value (env-less slice, local source). */
function eqOrNull(
  column: typeof healthCheckRunCaptures.environmentId | typeof healthCheckRunCaptures.sourceId,
  value: string | null | undefined,
): SQL {
  return value === null || value === undefined ? isNull(column) : eq(column, value);
}

/**
 * Store a run's captures in the run's transaction. A HEALTHY capture
 * replaces the previous healthy capture of the same slice (check x system x
 * environment x location), so only the last healthy response is kept; a
 * failing run's capture is kept for as long as the run itself (ON DELETE
 * CASCADE from health_check_runs, so run retention governs it).
 */
export async function storeRunCaptures({
  db,
  runId,
  configurationId,
  systemId,
  environmentId,
  sourceId,
  status,
  captures,
}: {
  db: Db;
  runId: string;
  configurationId: string;
  systemId: string;
  environmentId: string | null;
  sourceId: string | null | undefined;
  status: HealthCheckStatus;
  captures: RunCaptures;
}): Promise<void> {
  const healthy = isHealthyCapture(status);
  if (healthy) {
    await db
      .delete(healthCheckRunCaptures)
      .where(
        and(
          eq(healthCheckRunCaptures.configurationId, configurationId),
          eq(healthCheckRunCaptures.systemId, systemId),
          eqOrNull(healthCheckRunCaptures.environmentId, environmentId),
          eqOrNull(healthCheckRunCaptures.sourceId, sourceId),
          eq(healthCheckRunCaptures.healthy, true),
          ne(healthCheckRunCaptures.runId, runId),
        ),
      );
  }
  await db.insert(healthCheckRunCaptures).values({
    runId,
    configurationId,
    systemId,
    environmentId,
    sourceId: sourceId ?? null,
    healthy,
    captures,
  });
}

/** Read a run's captures (validated; malformed entries dropped). */
export async function readRunCaptures({
  db,
  runId,
}: {
  db: Db;
  runId: string;
}): Promise<RunCaptures | undefined> {
  const [row] = await db
    .select({ captures: healthCheckRunCaptures.captures })
    .from(healthCheckRunCaptures)
    .where(eq(healthCheckRunCaptures.runId, runId));
  if (!row) return undefined;
  const out: RunCaptures = {};
  for (const [entryId, raw] of Object.entries(row.captures)) {
    const parsed = CollectorCaptureSchema.safeParse(raw);
    if (parsed.success) out[entryId] = parsed.data;
  }
  return out;
}
