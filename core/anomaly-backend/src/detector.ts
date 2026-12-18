import type { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { CacheProvider } from "@checkstack/cache-api";
import * as schema from "./schema";
import { eq, and, isNull } from "drizzle-orm";
import {
  computeThresholds,
  isAnomalous,
  isCategoricalAnomalous,
  resolveEffectiveConfig,
  appendRecentSample,
  hasSettledAtNewLevel,
  hasChangedSinceSuppression,
  type AnomalyMetadata,
  type FieldBaseline,
} from "@checkstack/anomaly-common";
import type { Logger } from "@checkstack/backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { InferClient } from "@checkstack/common";
import { AnomalyService } from "./service";
import type { AnomalySettings, AnomalyDirection } from "@checkstack/anomaly-common";
import type { SignalService } from "@checkstack/signal-common";
import { ANOMALY_STATE_CHANGED } from "@checkstack/anomaly-common";
import { reportAnomalyProblem, type AnomalyProblems } from "./problems";
import type { AnomalyCacheInvalidator } from "./router-cache";
import {
  createDirectAnomalyEntityWriter,
  type AnomalyEntityWriter,
} from "./anomaly-entity";

// ─────────────────────────────────────────────────────────────────────────────
// Inline Fast Detector (Phase 1)
// ─────────────────────────────────────────────────────────────────────────────

import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { getHealthResultMeta } from "@checkstack/healthcheck-common";

export async function processCheckCompleted({
  systemId,
  configurationId,
  status,
  latencyMs: _latencyMs,
  result,
  timestamp: _timestamp,
  environmentId = null,
  db,
  cache,
  routerCache,
  logger,
  catalogClient,
  problems,
  signalService,
  collectorRegistry,
  entityWriter = createDirectAnomalyEntityWriter({ db }),
}: {
  systemId: string;
  configurationId: string;
  status: string;
  latencyMs?: number | undefined;
  result?: Record<string, unknown> | undefined;
  timestamp: string;
  /**
   * Environment the run was executed for. null = the env-less slice (no
   * environment membership). Threads through from the `checkCompleted` hook so
   * the baseline lookup resolves the per-env baseline instead of a cross-env
   * one — mirroring the analyzer's per-env upsert key. Optional only so legacy
   * callers/tests that omit it resolve the env-less slice rather than failing —
   * production always threads the hook payload.
   */
  environmentId?: string | null;
  db: SafeDatabase<typeof schema>;
  cache: CacheProvider;
  routerCache?: AnomalyCacheInvalidator;
  logger: Logger;
  catalogClient: InferClient<typeof CatalogApi>;
  /** The "Metric anomaly" problem handle confirmed and recovered anomalies are reported to. */
  problems: AnomalyProblems;
  signalService?: SignalService;
  collectorRegistry: CollectorRegistry;
  /**
   * Routes the writes that change the reactive `anomaly` entity (create,
   * confirm, unsuppress, recover, clear) through `handle.mutate` /
   * `handle.remove`. Per-run bookkeeping writes stay plain table writes.
   */
  entityWriter?: AnomalyEntityWriter;
}) {
  if (!result || status !== "healthy") {
    // Only analyze successful results for anomalies
    return;
  }

  const fieldsToCheck: {
    path: string;
    value: number | string | boolean;
    collectorId: string;
    fieldName: string;
  }[] = [];

  // `result` here is specifically the `collectors` dictionary where keys are UUIDs
  // e.g. { "uuid-1234": { "_collectorId": "healthcheck-http.request", "responseTimeMs": 50 } }
  for (const collectorData of Object.values(result)) {
    if (typeof collectorData === "object" && collectorData !== null) {
      const data = collectorData as Record<string, unknown>;
      const realCollectorId = data._collectorId;

      if (typeof realCollectorId === "string") {
        for (const [fieldName, value] of Object.entries(data)) {
          if (fieldName.startsWith("_")) continue;
          if (
            typeof value === "number" ||
            typeof value === "string" ||
            typeof value === "boolean"
          ) {
            fieldsToCheck.push({
              path: `collectors.${realCollectorId}.${fieldName}`,
              value,
              collectorId: realCollectorId,
              fieldName,
            });
          }
        }
      }
    }
  }

  if (fieldsToCheck.length === 0) return;

  // F2 fix: Fetch config ONCE above the field loop (was N+1 inside the loop)
  const anomalyService = new AnomalyService(db);
  let templateConfig: AnomalySettings | undefined;
  let assignmentConfig: Partial<AnomalySettings> | undefined;
  try {
    const templateRecord =
      await anomalyService.getAnomalyConfig(configurationId);
    templateConfig = templateRecord.data;
    const assignmentRecord = await anomalyService.getAnomalyAssignmentConfig(
      systemId,
      configurationId,
    );
    assignmentConfig = assignmentRecord?.data ?? undefined;
  } catch (error) {
    logger.warn(
      `Failed to fetch anomaly configuration for ${configurationId}`,
      error,
    );
  }

  // Batch fix: pre-load ALL existing 'spike' anomaly rows for this
  // (system, config, env) slice in ONE set-based SELECT and index by fieldPath,
  // instead of issuing one SELECT per field inside the loop (an N+1 on the
  // hottest anomaly path — this runs on every `checkCompleted`). Each field
  // appears once in `fieldsToCheck`, so a per-path map lookup is behaviourally
  // identical to the prior per-field query. The env predicate mirrors the
  // per-env baseline lookup: match `environmentId` when present, else the
  // env-less (NULL) slice.
  const anomalyEnvPredicate =
    environmentId === null
      ? isNull(schema.anomalies.environmentId)
      : eq(schema.anomalies.environmentId, environmentId);
  const existingSpikeRows = await db
    .select()
    .from(schema.anomalies)
    .where(
      and(
        eq(schema.anomalies.systemId, systemId),
        eq(schema.anomalies.configurationId, configurationId),
        anomalyEnvPredicate,
        eq(schema.anomalies.kind, "spike"),
      ),
    );
  const existingSpikeByPath = new Map<
    string,
    (typeof existingSpikeRows)[number]
  >();
  for (const row of existingSpikeRows) {
    existingSpikeByPath.set(row.fieldPath, row);
  }

  // Check each field
  for (const { path, value, collectorId, fieldName } of fieldsToCheck) {
    // Cache key mirrors the analyzer's, including the env slice, so a per-env
    // baseline never shadows another env's cached entry. The env-less slice
    // uses "<none>" (matches the analyzer's cache key).
    const envSegment = environmentId ?? "<none>";
    const cacheKey = `baseline:${configurationId}:${systemId}:${envSegment}:${path}`;
    let baseline = await cache.get<FieldBaseline>({ key: cacheKey });

    if (!baseline) {
      // Resolve the per-env baseline: match environmentId when present, or the
      // env-less (NULL) slice otherwise. `nullsNotDistinct()` on the unique
      // constraint guarantees exactly one env-less row per path.
      const envPredicate =
        environmentId === null
          ? isNull(schema.anomalyBaselines.environmentId)
          : eq(schema.anomalyBaselines.environmentId, environmentId);
      const [dbBaseline] = await db
        .select()
        .from(schema.anomalyBaselines)
        .where(
          and(
            eq(schema.anomalyBaselines.systemId, systemId),
            eq(schema.anomalyBaselines.configurationId, configurationId),
            envPredicate,
            eq(schema.anomalyBaselines.fieldPath, path),
          ),
        )
        .limit(1);

      if (dbBaseline) {
        baseline = {
          mean: dbBaseline.mean,
          stdDev: dbBaseline.stdDev,
          trendSlope: dbBaseline.trendSlope,
          sampleCount: dbBaseline.sampleCount,
          computedAt: dbBaseline.computedAt.toISOString(),
          dominantValue: dbBaseline.dominantValue ?? undefined,
          dominantRatio: dbBaseline.dominantRatio ?? undefined,
        };
        await cache.set({ key: cacheKey, value: baseline, ttlMs: 1000 * 60 * 60 }); // 1 hour TTL
      }
    }

    if (!baseline) {
      continue; // Learning phase (no baseline yet)
    }

    let schemaDirection: AnomalyDirection | undefined;
    let schemaSensitivity: number | undefined;
    let schemaConfirmationWindow: number | undefined;
    let schemaDriftEnabled: boolean | undefined;
    let schemaDriftThreshold: number | undefined;
    let schemaMinAbsoluteDelta: number | undefined;
    let schemaMinRelativeDelta: number | undefined;
    const collector = collectorRegistry.getCollector(collectorId);
    if (collector) {
      const collectorSchema = collector.collector.result.schema;
      if ("shape" in collectorSchema) {
        const shape = collectorSchema.shape as Record<string, z.ZodTypeAny>;
        const fieldSchema = shape[fieldName];
        if (fieldSchema) {
          const meta = getHealthResultMeta(fieldSchema);
          schemaDirection = meta?.["x-anomaly-direction"];
          schemaSensitivity = meta?.["x-anomaly-sensitivity"];
          schemaConfirmationWindow = meta?.["x-anomaly-confirmation-window"];
          schemaDriftEnabled = meta?.["x-anomaly-drift-enabled"];
          schemaDriftThreshold = meta?.["x-anomaly-drift-threshold"];
          schemaMinAbsoluteDelta = meta?.["x-anomaly-min-absolute-delta"];
          schemaMinRelativeDelta = meta?.["x-anomaly-min-relative-delta"];
        }
      }
    }

    const {
      enabled: effectiveEnabled,
      sensitivity: effectiveSensitivity,
      confirmationWindow: effectiveConfirmation,
      direction: effectiveDirection,
      minAbsoluteDelta: effectiveMinAbsolute,
      minRelativeDelta: effectiveMinRelative,
    } = resolveEffectiveConfig(path, templateConfig, assignmentConfig, {
      sensitivity: schemaSensitivity,
      confirmationWindow: schemaConfirmationWindow,
      driftEnabled: schemaDriftEnabled,
      driftThreshold: schemaDriftThreshold,
      minAbsoluteDelta: schemaMinAbsoluteDelta,
      minRelativeDelta: schemaMinRelativeDelta,
    });

    if (!effectiveEnabled) {
      continue;
    }

    const direction = effectiveDirection ?? schemaDirection;

    if (!direction) {
      continue; // No direction configured (e.g. explicitly disabled in schema)
    }

    let anomalous = false;
    let deviation = 0;

    if (direction === "dominance") {
      anomalous = isCategoricalAnomalous(
        value,
        baseline.dominantValue,
        baseline.dominantRatio,
        effectiveSensitivity,
      );
      deviation = 0; // Categorical shifts do not have a standard deviation
    } else if (typeof value === "number") {
      const thresholds = computeThresholds(
        baseline.mean,
        baseline.stdDev,
        direction,
        effectiveSensitivity,
      );
      anomalous = isAnomalous({
        value,
        mean: baseline.mean,
        thresholds,
        minAbsoluteDelta: effectiveMinAbsolute,
        minRelativeDelta: effectiveMinRelative,
      });
      deviation =
        baseline.stdDev > 0
          ? Math.abs(value - baseline.mean) / baseline.stdDev
          : 0;
    }

    // Resolve the per-env anomaly row from the batch-preloaded map (keyed by
    // fieldPath). Behaviourally identical to the prior per-field SELECT: an
    // anomaly for this check in env A is a distinct row from env B - a healthy
    // value in one env never merges with (or masks) an anomaly in another.
    const existingAnomaly = existingSpikeByPath.get(path);

    if (anomalous) {
      if (!existingAnomaly) {
        const anomalyId = crypto.randomUUID();
        let inserted: { id: string } | undefined;
        await entityWriter.write({
          id: anomalyId,
          apply: async ({ tx }) => {
            [inserted] = await tx
              .insert(schema.anomalies)
              .values({
                id: anomalyId,
                systemId,
                configurationId,
                environmentId,
                fieldPath: path,
                kind: "spike",
                state: "suspicious",
                direction:
                  typeof value === "number"
                    ? value > baseline.mean
                      ? "above"
                      : "below"
                    : "above",
                baselineValue: baseline.mean,
                baselineStdDev: baseline.stdDev,
                observedValue: String(value),
                deviation,
                suspiciousRunCount: 1,
                confirmationThreshold: effectiveConfirmation,
              })
              .returning({ id: schema.anomalies.id });
          },
        });

        // Invalidate router-level cache before signal so dashboards that
        // refetch in response see the new "suspicious" entry.
        if (inserted) {
          await routerCache?.invalidateAnomalies();
        }

        // F8: Emit signal for state transition
        if (signalService && inserted) {
          await signalService.broadcast({
            signal: ANOMALY_STATE_CHANGED,
            payload: {
              systemId,
              anomalyId: inserted.id,
              newState: "suspicious",
            },
          });
        }
      } else if (existingAnomaly.state === "suspicious") {
        const newCount = existingAnomaly.suspiciousRunCount + 1;
        if (newCount >= existingAnomaly.confirmationThreshold) {
          await entityWriter.write({
            id: existingAnomaly.id,
            apply: async ({ tx }) => {
              await tx
                .update(schema.anomalies)
                .set({
                  state: "anomaly",
                  confirmedAt: new Date(),
                  observedValue: String(value),
                  deviation,
                })
                .where(eq(schema.anomalies.id, existingAnomaly.id));
            },
          });
          logger.debug(`Anomaly confirmed for ${systemId} on ${path}`);

          await routerCache?.invalidateAnomalies();

          // F8: Emit signal for state transition
          if (signalService) {
            await signalService.broadcast({
              signal: ANOMALY_STATE_CHANGED,
              payload: {
                systemId,
                anomalyId: existingAnomaly.id,
                newState: "anomaly",
              },
            });
          }

          // Report the transition to the problems platform (it drives notifications).
          await reportAnomalyProblem({
            edge: "confirmed",
            anomalyKind: "spike",
            configurationId,
            startedAt: existingAnomaly.startedAt,
            systemId,
            environmentId,
            fieldPath: path,
            observedValue: value,
            baselineMean: baseline.mean,
            catalogClient,
            problems,
            logger,
          });
        } else {
          await db
            .update(schema.anomalies)
            .set({
              suspiciousRunCount: newCount,
              observedValue: String(value),
              deviation,
            })
            .where(eq(schema.anomalies.id, existingAnomaly.id));
        }
      } else if (existingAnomaly.state === "anomaly") {
        // PART B: a suppressed anomaly auto-unsuppresses once the metric
        // "changes again" — the observed value moves outside the relative band
        // around the value it was suppressed at. We detect that here (the only
        // place fresh samples flow through) before the self-resolution check so
        // a re-activated anomaly resumes normal lifecycle handling.
        const suppressedValue = existingAnomaly.suppressedValue;
        if (
          existingAnomaly.suppressedAt &&
          typeof value === "number" &&
          typeof suppressedValue === "number" &&
          hasChangedSinceSuppression({
            observedValue: value,
            suppressedValue,
          })
        ) {
          await entityWriter.write({
            id: existingAnomaly.id,
            apply: async ({ tx }) => {
              await tx
                .update(schema.anomalies)
                .set({
                  suppressedAt: null,
                  suppressedValue: null,
                  suppressedBaseline: null,
                  observedValue: String(value),
                  deviation,
                })
                .where(eq(schema.anomalies.id, existingAnomaly.id));
            },
          });
          await routerCache?.invalidateAnomalies();
          if (signalService) {
            await signalService.broadcast({
              signal: ANOMALY_STATE_CHANGED,
              payload: {
                systemId,
                anomalyId: existingAnomaly.id,
                newState: "anomaly",
              },
            });
          }
          // Suppression cleared the problem; the metric moving again opens it
          // again (as flapping when it comes back within the lookback).
          await reportAnomalyProblem({
            edge: "unsuppressed",
            anomalyKind: "spike",
            configurationId,
            startedAt: existingAnomaly.startedAt,
            systemId,
            environmentId,
            fieldPath: path,
            observedValue: value,
            baselineMean: baseline.mean,
            catalogClient,
            problems,
            logger,
          });
          continue;
        }

        // PART A: self-resolution. The value is still anomalous against the
        // (stale) baseline, but if the recent healthy samples have settled into
        // a tight relative band the metric has found a new normal — resolve
        // independently of the slow baseline analyzer. We keep a rolling window
        // of recent samples on the row's metadata (shared Postgres, so every
        // pod sees the same window).
        if (typeof value === "number") {
          const metadata = (existingAnomaly.metadata ??
            {}) as AnomalyMetadata;
          const recentSamples = appendRecentSample(
            metadata.recentSamples,
            value,
          );

          if (hasSettledAtNewLevel(recentSamples)) {
            await entityWriter.write({
              id: existingAnomaly.id,
              apply: async ({ tx }) => {
                await tx
                  .update(schema.anomalies)
                  .set({
                    state: "recovered",
                    recoveredAt: new Date(),
                    observedValue: String(value),
                    deviation,
                    metadata: { ...metadata, recentSamples: [] },
                  })
                  .where(eq(schema.anomalies.id, existingAnomaly.id));
              },
            });
            logger.debug(
              `Anomaly self-resolved (settled at new level) for ${systemId} on ${path}`,
            );

            await routerCache?.invalidateAnomalies();

            if (signalService) {
              await signalService.broadcast({
                signal: ANOMALY_STATE_CHANGED,
                payload: {
                  systemId,
                  anomalyId: existingAnomaly.id,
                  newState: "recovered",
                },
              });
            }

            await reportAnomalyProblem({
              edge: "recovered",
              anomalyKind: "spike",
              configurationId,
              startedAt: existingAnomaly.startedAt,
              systemId,
              environmentId,
              fieldPath: path,
              observedValue: value,
              baselineMean: baseline.mean,
              catalogClient,
              problems,
              logger,
            });
            continue;
          }

          await db
            .update(schema.anomalies)
            .set({
              observedValue: String(value),
              deviation,
              metadata: { ...metadata, recentSamples },
            })
            .where(eq(schema.anomalies.id, existingAnomaly.id));
        } else {
          await db
            .update(schema.anomalies)
            .set({
              observedValue: String(value),
              deviation,
            })
            .where(eq(schema.anomalies.id, existingAnomaly.id));
        }
      }
    } else {
      if (existingAnomaly) {
        if (existingAnomaly.state === "suspicious") {
          await entityWriter.remove({
            id: existingAnomaly.id,
            apply: async ({ tx }) => {
              await tx
                .delete(schema.anomalies)
                .where(eq(schema.anomalies.id, existingAnomaly.id));
            },
          });

          // A cleared suspicion is a dashboard-visible state going away, so it
          // needs the same cache-drop + signal every other transition does —
          // otherwise the "Suspicious behaviour" badge/signal sticks around
          // until an incidental refetch.
          await routerCache?.invalidateAnomalies();

          if (signalService) {
            await signalService.broadcast({
              signal: ANOMALY_STATE_CHANGED,
              payload: {
                systemId,
                anomalyId: existingAnomaly.id,
                newState: "cleared",
              },
            });
          }
        } else if (existingAnomaly.state === "anomaly") {
          await entityWriter.write({
            id: existingAnomaly.id,
            apply: async ({ tx }) => {
              await tx
                .update(schema.anomalies)
                .set({
                  state: "recovered",
                  recoveredAt: new Date(),
                  observedValue: String(value),
                  // Baseline-relative recovery clears any active suppression
                  // and the rolling self-resolution window: the row is no
                  // longer active.
                  suppressedAt: null,
                  suppressedValue: null,
                  suppressedBaseline: null,
                })
                .where(eq(schema.anomalies.id, existingAnomaly.id));
            },
          });
          logger.debug(`Anomaly recovered for ${systemId} on ${path}`);

          await routerCache?.invalidateAnomalies();

          // F8: Emit signal for state transition
          if (signalService) {
            await signalService.broadcast({
              signal: ANOMALY_STATE_CHANGED,
              payload: {
                systemId,
                anomalyId: existingAnomaly.id,
                newState: "recovered",
              },
            });
          }

          // Report the transition to the problems platform (it drives notifications).
          await reportAnomalyProblem({
            edge: "recovered",
            anomalyKind: "spike",
            configurationId,
            startedAt: existingAnomaly.startedAt,
            systemId,
            environmentId,
            fieldPath: path,
            observedValue: value,
            baselineMean: baseline.mean,
            catalogClient,
            problems,
            logger,
          });
        }
      }
    }
  }
}
