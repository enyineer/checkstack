/**
 * The "telemetry-pull" satellite capability handler: a satellite executes PULL
 * runs for the telemetry source instances BOUND to it and forwards the produced
 * records; core assigns those instances (via `buildCapabilityConfig`), resolves
 * their config secrets just-in-time (`resolveSecret`), ingests the forwarded
 * batches (`handleTelemetryBatch`), and mirrors per-instance pull health
 * (`handleCapabilityStatus`). Mirrors metricstream's metric-scrape handler.
 *
 * AUTHORIZATION MODEL: a pull produces no token. A batch/status/secret is
 * authorized purely by the instance BINDING - core accepts an entry only when
 * the instance exists, is enabled, AND `instance.satelliteId === satelliteId`. A
 * mismatch (a satellite reporting for an instance it is not bound to) is rejected
 * and counted, never fed to the sink or resolved. This is the same "binding is
 * the authorization" shape the health-result and metric-scrape paths use.
 *
 * The handler NEVER duplicates routing logic: forwarded records go through the
 * SAME per-instance bound sink the core pull runner + webhook paths use, so
 * signal routing, stream ownership and per-signal accept/reject apply identically.
 *
 * SECRETS: config secrets NEVER ride the `capability_config` push (it re-crosses
 * the wire on every reconnect). The config only advertises which fields are
 * secret (`secretFields`); the agent fetches each field JIT via
 * `capability_secret_request` -> {@link resolveSecret}, which is binding-authorized
 * and returns the resolved value over the channel only.
 */

import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { eq, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  TELEMETRY_PULL_ADVERTISED_CAPABILITY,
  TELEMETRY_PULL_CAPABILITY_KIND,
  TELEMETRY_SIGNALS,
  TelemetryPullBatchSchema,
  TelemetryPullSecretRequestSchema,
  TelemetryPullStatusSchema,
  countWireRecords,
  wirePullRecordsToNormalized,
  type TelemetryPullConfig,
  type TelemetryPullInstanceConfig,
  type SourceBinding,
  type TelemetryPullSecretResponse,
  type TelemetryRecordMap,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import type { SatelliteCapabilityHandler } from "@checkstack/satellite-backend-api";
import * as schema from "../schema";
import { telemetrySources } from "../schema";
import { loadSourceRow, listSatelliteBoundSourceRows } from "../service";
import type { BoundTelemetrySink } from "@checkstack/telemetry-backend-api";
import {
  isSecretMarkerFor,
  clearSecretValue,
  listSecretFields,
  stripSecretsForRead,
  type SourceSecretStore,
} from "../secrets";
import { isSecretReference } from "@checkstack/secrets-common";
import type { SecretResolverService } from "@checkstack/secrets-backend";
import { clampInterval } from "../reconciler";
import { DEFAULT_PULL_TIMEOUT_MS } from "../runner";
import type { TelemetrySourceHealthEvent } from "../problems";
import { createBoundSink } from "../bound-sink";
import type { TelemetrySinkRegistry, TelemetrySourceRegistry } from "../extension-points";

type Db = SafeDatabase<typeof schema>;

/** Normalized records for one pull run, keyed by signal (empty per absent signal). */
type NormalizedBySignal = { [S in TelemetrySignal]?: TelemetryRecordMap[S][] };

/**
 * Emit one signal's normalized records through the bound sink. Generic in the
 * signal so `normalized[signal]` and `sink.emit({ signal, records })` share ONE `S` (the
 * indexed-assignment typing pattern telemetry-common's `copyWireSignal` uses),
 * letting a `for (const signal of TELEMETRY_SIGNALS)` loop drive every signal
 * without hand-written per-signal blocks. A no-op (0/0) when the signal is absent.
 */
async function emitSignal<S extends TelemetrySignal>({
  sink,
  normalized,
  signal,
}: {
  sink: BoundTelemetrySink;
  normalized: NormalizedBySignal;
  signal: S;
}): Promise<{ accepted: number; rejected: number }> {
  const records = normalized[signal];
  if (!records || records.length === 0) return { accepted: 0, rejected: 0 };
  const result = await sink.emit({ signal, records });
  return { accepted: result.accepted, rejected: result.rejected };
}

/**
 * Drive the type's optional `pull.onRunFailure` / `pull.onRunRecovery` health
 * hooks off the failure-count TRANSITION a satellite status report implies - so
 * satellite-executed pulls surface source health exactly like the core-scheduled
 * runner does. A count that went UP is a just-recorded failure; a count that
 * returned to zero from a non-zero previous is a recovery. Both are best-effort:
 * `config` is the STORED config (secret markers unresolved), and a throw is
 * logged, never affecting status bookkeeping. Module-level and exported so the
 * transition-to-hook mapping is unit-testable without a database.
 */
export async function invokePullHealthHooks({
  sourceRegistry,
  logger,
  row,
  previousFailures,
  nextFailures,
  error,
}: {
  sourceRegistry: TelemetrySourceRegistry;
  logger: Logger;
  row: {
    id: string;
    sourceTypeId: string;
    name: string;
    config: Record<string, unknown>;
    bindings: SourceBinding[];
  };
  previousFailures: number;
  nextFailures: number;
  error: string | null;
}): Promise<void> {
  const pull = sourceRegistry.get(row.sourceTypeId)?.pull;
  if (!pull) return;
  try {
    if (nextFailures > previousFailures && pull.onRunFailure) {
      await pull.onRunFailure({
        sourceId: row.id,
        sourceName: row.name,
        config: row.config,
        error: error ?? "pull run failed",
        consecutiveFailures: nextFailures,
        bindings: row.bindings,
      });
    } else if (
      previousFailures > 0 &&
      nextFailures === 0 &&
      pull.onRunRecovery
    ) {
      await pull.onRunRecovery({
        sourceId: row.id,
        sourceName: row.name,
        config: row.config,
        bindings: row.bindings,
      });
    }
  } catch (hookError) {
    logger.warn(
      `telemetry: pull health hook failed for ${row.id}: ${String(hookError)}`,
    );
  }
}

export function createTelemetryPullCapabilityHandler({
  db,
  sourceRegistry,
  sinkRegistry,
  secretStore,
  secretResolver,
  logger,
  reportHealth,
  now = () => new Date(),
}: {
  db: Db;
  sourceRegistry: TelemetrySourceRegistry;
  sinkRegistry: TelemetrySinkRegistry;
  /** Config-secret channel; resolves ONE field JIT for `resolveSecret`. */
  secretStore: SourceSecretStore;
  /** `${{ secrets.NAME }}` reference resolver, so a REFERENCE-valued x-secret
   * field is also resolved core-side and delivered to the satellite JIT -
   * without this, the agent would receive the literal template string. */
  secretResolver: SecretResolverService;
  logger: Logger;
  /** Source-health edges (the "Telemetry source failing" problem). Best-effort. */
  reportHealth?: (event: TelemetrySourceHealthEvent) => Promise<void>;
  now?: () => Date;
}): SatelliteCapabilityHandler {
  /**
   * Build the instance set this satellite should pull: every ENABLED, satellite-
   * bound instance whose type is registered, pull-capable and satellite-capable.
   * Config carries the NON-SECRET values only (secret markers are OMITTED and
   * listed in `secretFields`); the agent fetches each secret JIT via
   * {@link resolveSecret}. Always returns the complete set so the agent converges
   * exactly - a de-bound / deleted / disabled instance disappears from the list.
   */
  async function buildCapabilityConfig({
    satelliteId,
  }: {
    satelliteId: string;
  }): Promise<TelemetryPullConfig> {
    const rows = await listSatelliteBoundSourceRows({ db, satelliteId });
    const instances: TelemetryPullInstanceConfig[] = [];
    // Dedupe "type not available" logs so many instances of one missing type do
    // not spam the log on every reconcile push.
    const warnedTypes = new Set<string>();

    for (const row of rows) {
      const type = sourceRegistry.get(row.sourceTypeId);
      if (!type?.pull || !type.supportsSatellite) {
        if (!warnedTypes.has(row.sourceTypeId)) {
          warnedTypes.add(row.sourceTypeId);
          logger.debug(
            `telemetry: skipping satellite-bound source of type "${row.sourceTypeId}" ` +
              `(unknown, non-pull, or not satellite-capable) for satellite ${satelliteId}`,
          );
        }
        continue;
      }

      const boundSignals = [...new Set(row.bindings.map((b) => b.signal))];
      // The wire schema requires at least one bound signal; an instance with no
      // bindings routes nothing, so there is nothing to execute on the edge.
      if (boundSignals.length === 0) continue;

      const { config, storedSecretFields } = stripSecretsForRead({
        storedConfig: row.config,
        sourceId: row.id,
        secretFields: listSecretFields(type.config.schema),
      });
      // x-secret fields holding a `${{ secrets.NAME }}` REFERENCE (rather than
      // a stored marker) are secrets too: never push the template to the edge -
      // list the field so the agent fetches the resolved value JIT.
      for (const field of listSecretFields(type.config.schema)) {
        const value = config[field];
        if (typeof value === "string" && isSecretReference(value)) {
          delete config[field];
          if (!storedSecretFields.includes(field)) storedSecretFields.push(field);
        }
      }
      instances.push({
        id: row.id,
        sourceTypeId: row.sourceTypeId,
        name: row.name,
        intervalSeconds: clampInterval({
          requested: row.intervalSeconds,
          defaultSeconds: type.pull.defaultIntervalSeconds,
          minSeconds: type.pull.minIntervalSeconds,
        }),
        timeoutMs: DEFAULT_PULL_TIMEOUT_MS,
        config,
        secretFields: storedSecretFields,
        boundSignals,
      });
    }

    // An empty set is pushed too: it is how a satellite learns that its last
    // source was removed, disabled or moved.
    return { instances };
  }

  /**
   * Resolve ONE bound instance's config secret JIT (a `capability_secret_request`
   * the WS handler routes here). BINDING IS THE AUTHORIZATION: the field is
   * resolved ONLY when the instance exists, is enabled AND is bound to the
   * requesting satellite - a mismatch/unknown/disabled instance returns an error
   * WITHOUT touching the secret store. The requested field must currently hold a
   * secret marker on the row. Returns `{ value }` (absent when the field holds no
   * stored secret). The plaintext is never persisted or logged.
   */
  async function resolveSecret({
    satelliteId,
    payload,
  }: {
    satelliteId: string;
    payload: unknown;
  }): Promise<{ payload?: unknown; error?: string }> {
    const parsed = TelemetryPullSecretRequestSchema.safeParse(payload);
    if (!parsed.success) {
      return { error: "invalid telemetry-pull secret request" };
    }
    const { instanceId, field } = parsed.data;

    const row = await loadSourceRow({ db, id: instanceId });
    if (!row || !row.enabled || row.satelliteId !== satelliteId) {
      logger.warn(
        `telemetry: rejecting secret request from satellite ${satelliteId} ` +
          `for source ${instanceId} it is not bound to`,
      );
      return { error: "source not bound to this satellite" };
    }

    // The field must actually be a secret on this row - a satellite names a
    // field, it does not get to pull an arbitrary internal-store key. Two
    // legitimate shapes: a stored marker (resolved from the internal store)
    // or a `${{ secrets.NAME }}` REFERENCE on an x-secret field (resolved via
    // the platform secret resolver) - both deliver plaintext JIT.
    const rawValue = row.config[field];
    const isStoredMarker = isSecretMarkerFor({
      value: rawValue,
      sourceId: instanceId,
      field,
    });
    const type = sourceRegistry.get(row.sourceTypeId);
    const referenceValue =
      !isStoredMarker &&
      typeof rawValue === "string" &&
      isSecretReference(rawValue) &&
      type !== undefined &&
      listSecretFields(type.config.schema).includes(field)
        ? { raw: rawValue }
        : null;
    // Written in the clear by an older release and not moved yet (see
    // `clear-secret-backfill.ts`): the read lists it as a secret all the same.
    const clearValue =
      type !== undefined && listSecretFields(type.config.schema).includes(field)
        ? clearSecretValue({ value: rawValue, sourceId: instanceId, field })
        : undefined;
    if (!isStoredMarker && !referenceValue && clearValue === undefined) {
      return { error: "field is not a stored secret" };
    }

    try {
      let value: string | undefined = clearValue;
      if (isStoredMarker) {
        value = await secretStore.resolveField({
          sourceId: instanceId,
          field,
        });
      }
      // The reference stands in the row, or (saved by an older release) behind
      // the marker in the secret store.
      const reference =
        referenceValue?.raw ??
        (value !== undefined && isSecretReference(value) ? value : undefined);
      if (reference !== undefined && type !== undefined) {
        // Resolve the reference through the schema-aware resolver so multi-
        // reference templates and surrounding text behave exactly as they do
        // for core-side execution.
        const resolved = await secretResolver.resolveBySchema({
          value: { [field]: reference } as Record<string, unknown>,
          schema: type.config.schema,
        });
        const resolvedField = resolved.resolved[field];
        value = typeof resolvedField === "string" ? resolvedField : undefined;
      }
      const response: TelemetryPullSecretResponse =
        value === undefined ? {} : { value };
      return { payload: response };
    } catch (error) {
      logger.warn(
        `telemetry: failed to resolve secret for satellite pull source ${instanceId}: ${String(error)}`,
      );
      return { error: "failed to resolve secret" };
    }
  }

  /**
   * Ingest one forwarded pull batch. Each entry is authorized by its instance's
   * binding to the sending satellite; records for an unknown / mismatched /
   * disabled instance are rejected (counted), never fed to a sink. Matched
   * entries route through the SAME per-instance bound sink the core pull path
   * uses, so signal routing and per-signal accept/reject apply identically.
   */
  async function handleTelemetryBatch({
    satelliteId,
    payload,
    droppedByGroup,
  }: {
    satelliteId: string;
    payload: unknown;
    droppedByGroup?: Record<string, number>;
  }): Promise<{ accepted: number; rejected: number; retryable?: boolean }> {
    const parsed = TelemetryPullBatchSchema.safeParse(payload);
    if (!parsed.success) {
      // A malformed batch is terminal, not transient: dropping it (non-retryable)
      // avoids an infinite resend of an un-parseable frame.
      logger.warn(
        `telemetry: dropping malformed telemetry-pull batch from satellite ${satelliteId}: ${parsed.error.message}`,
      );
      return { accepted: 0, rejected: 0, retryable: false };
    }

    const entries = parsed.data;
    const dropEntries = Object.entries(droppedByGroup ?? {}).filter(
      ([, count]) => count > 0,
    );
    if (entries.length === 0 && dropEntries.length === 0) {
      return { accepted: 0, rejected: 0 };
    }

    // Resolve every referenced instance's binding in ONE query (avoid an N+1) -
    // union of the payload's instances AND any drop-only instances, since a drop
    // can be reported for an instance with no records in this batch.
    const instanceIds = [
      ...new Set([
        ...entries.map((e) => e.instanceId),
        ...dropEntries.map(([instanceId]) => instanceId),
      ]),
    ];
    const rows = await db
      .select({
        id: telemetrySources.id,
        sourceTypeId: telemetrySources.sourceTypeId,
        satelliteId: telemetrySources.satelliteId,
        enabled: telemetrySources.enabled,
        bindings: telemetrySources.bindings,
      })
      .from(telemetrySources)
      .where(inArray(telemetrySources.id, instanceIds));
    const byId = new Map(rows.map((r) => [r.id, r]));

    let accepted = 0;
    let rejected = 0;
    for (const entry of entries) {
      const row = byId.get(entry.instanceId);
      // BINDING IS THE AUTHORIZATION: reject an unknown, disabled, or mismatched
      // instance. Count its records as rejected (dropped).
      if (!row || !row.enabled || row.satelliteId !== satelliteId) {
        const count = countWireRecords(entry.records);
        rejected += count;
        logger.warn(
          `telemetry: satellite ${satelliteId} forwarded pull records for source ` +
            `${entry.instanceId} it is not bound to; rejecting ${count} record(s)`,
        );
        continue;
      }

      const { sink } = createBoundSink({
        bindings: row.bindings,
        sinkRegistry,
        sourceRef: { sourceId: row.id, sourceTypeId: row.sourceTypeId },
        now,
      });
      const normalized = wirePullRecordsToNormalized(entry.records);
      for (const signal of TELEMETRY_SIGNALS) {
        const r = await emitSignal({ sink, normalized, signal });
        accepted += r.accepted;
        rejected += r.rejected;
      }
    }

    // Telemetry has no per-source in-transit drop recorder (unlike metricstream's
    // per-stream activity table); attribute nothing, just log the binding-valid
    // drops so the loss is observable without inventing a new table.
    for (const [instanceId, dropped] of dropEntries) {
      const row = byId.get(instanceId);
      if (!row || !row.enabled || row.satelliteId !== satelliteId) {
        logger.debug(
          `telemetry: satellite ${satelliteId} reported ${dropped} in-transit ` +
            `drop(s) for source ${instanceId} it is not bound to; ignoring`,
        );
        continue;
      }
      logger.debug(
        `telemetry: satellite ${satelliteId} dropped ${dropped} record(s) in ` +
          `transit for source ${instanceId}`,
      );
    }

    return { accepted, rejected };
  }

  /**
   * Mirror per-instance pull health reported by the satellite. Each entry is
   * binding-validated; the row's `lastRunAt` / `lastError` / `consecutiveFailures`
   * are set from the values the agent owns (absolute failure count, like
   * metric-scrape).
   */
  async function handleCapabilityStatus({
    satelliteId,
    payload,
  }: {
    satelliteId: string;
    payload: unknown;
  }): Promise<void> {
    const parsed = TelemetryPullStatusSchema.safeParse(payload);
    if (!parsed.success) {
      logger.warn(
        `telemetry: dropping malformed telemetry-pull status from satellite ${satelliteId}: ${parsed.error.message}`,
      );
      return;
    }

    const entries = parsed.data;
    if (entries.length === 0) return;

    // Resolve every referenced instance's binding in ONE query (sibling
    // handleTelemetryBatch batches the same way), then apply per-row UPDATEs.
    // `consecutiveFailures` (the PREVIOUS stored count) plus the type/name/
    // config/bindings are selected so we can drive the health hooks on the
    // failure/recovery TRANSITION the agent's absolute count implies.
    const instanceIds = [...new Set(entries.map((e) => e.instanceId))];
    const rows = await db
      .select({
        id: telemetrySources.id,
        sourceTypeId: telemetrySources.sourceTypeId,
        name: telemetrySources.name,
        config: telemetrySources.config,
        bindings: telemetrySources.bindings,
        consecutiveFailures: telemetrySources.consecutiveFailures,
        satelliteId: telemetrySources.satelliteId,
        enabled: telemetrySources.enabled,
      })
      .from(telemetrySources)
      .where(inArray(telemetrySources.id, instanceIds));
    const byId = new Map(rows.map((r) => [r.id, r]));

    for (const entry of entries) {
      const row = byId.get(entry.instanceId);

      // BINDING IS THE AUTHORIZATION: ignore status for an instance this
      // satellite is not bound to (a stale report after a rebind, or a forged
      // one) OR one that is DISABLED - the batch + secret paths both reject a
      // disabled instance, so its health fields must not be overwritten either.
      if (!row || !row.enabled || row.satelliteId !== satelliteId) {
        logger.warn(
          `telemetry: ignoring telemetry-pull status from satellite ${satelliteId} ` +
            `for source ${entry.instanceId} it is not bound to (or disabled)`,
        );
        continue;
      }

      const previousFailures = row.consecutiveFailures;
      await db
        .update(telemetrySources)
        .set({
          lastRunAt: entry.lastRunAt ? new Date(entry.lastRunAt) : null,
          lastError: entry.lastError ?? null,
          consecutiveFailures: entry.consecutiveFailures,
          updatedAt: now(),
        })
        .where(eq(telemetrySources.id, entry.instanceId));

      await invokePullHealthHooks({
        sourceRegistry,
        logger,
        row,
        previousFailures,
        nextFailures: entry.consecutiveFailures,
        error: entry.lastError ?? null,
      });
      if (reportHealth) {
        if (entry.consecutiveFailures > previousFailures) {
          await reportHealth({
            sourceId: row.id,
            condition: "failing",
            consecutiveFailures: entry.consecutiveFailures,
            error: entry.lastError ?? "pull run failed",
          });
        } else if (previousFailures > 0 && entry.consecutiveFailures === 0) {
          await reportHealth({ sourceId: row.id, condition: "recovered" });
        }
      }
    }
  }

  return {
    id: TELEMETRY_PULL_CAPABILITY_KIND,
    preVersioningKind: "telemetry-pull",
    advertises: [
      {
        id: TELEMETRY_PULL_ADVERTISED_CAPABILITY,
        label: "Telemetry pull",
        description:
          "Executes pull telemetry sources (Prometheus scrape, Kubernetes events) from inside this satellite's zone, so the core never opens a firewall hole to reach them.",
        order: 10,
      },
    ],
    // Batch, status and secret request have three shapes, each read above.
    payload: new Versioned({ version: 1, schema: z.unknown() }),
    buildCapabilityConfig,
    resolveSecret,
    handleTelemetryBatch,
    handleCapabilityStatus,
  };
}
