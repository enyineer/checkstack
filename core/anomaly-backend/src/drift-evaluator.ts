import type { SafeDatabase } from "@checkstack/backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { InferClient, Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import {
  ANOMALY_STATE_CHANGED,
  ANOMALY_TREND_DETECTED,
  detectDrift,
  resolveEffectiveConfig,
  isDriftFlatRelative,
  STABLE_DRIFT_RESOLUTION_RUN_COUNT,
  type AnomalyDirection,
  type AnomalyMetadata,
  type AnomalySettings,
  type FieldBaseline,
} from "@checkstack/anomaly-common";
import { and, eq, isNull } from "drizzle-orm";
import * as schema from "./schema";
import { reportAnomalyProblem, type AnomalyProblems } from "./problems";
import {
  closeUnwatchedAnomaly,
  forgetSettledLevel,
  groupDetectorRows,
  isDetectorRow,
  type DetectorRows,
} from "./open-anomalies";
import { watchedDirection } from "./collector-fields";
import type { AnomalyCacheInvalidator } from "./router-cache";
import {
  createDirectAnomalyEntityWriter,
  type AnomalyEntityWriter,
} from "./anomaly-entity";

/** Minimum analyzer-run count required before suspicious drift is confirmed. */
const DRIFT_CONFIRMATION_THRESHOLD = 2;
/** Minimum sample count before drift detection runs (matches spike cold-start). */
const DRIFT_MIN_SAMPLES = 24;

/**
 * Load the 'drift' anomaly rows that matter now (see `isDetectorRow`) for a
 * (system, config, env) slice in ONE set-based SELECT, keyed by fieldPath. The baseline analyzer calls this
 * once per env before its field loop and threads the map into
 * {@link evaluateDrift} as `existingDriftRows`, so the per-field drift lookup is
 * an in-memory map read instead of an N+1 SELECT per field. Each field maps to a
 * distinct fieldPath (and thus a distinct row), so a preloaded snapshot is
 * behaviorally identical to a fresh per-field query.
 */
export async function loadExistingDriftRows({
  db,
  systemId,
  configurationId,
  environmentId,
  fieldPath,
}: {
  db: SafeDatabase<typeof schema>;
  systemId: string;
  configurationId: string;
  environmentId: string | null;
  /** Only this field; every field when omitted. */
  fieldPath?: string;
}): Promise<DetectorRows> {
  const envPredicate =
    environmentId === null
      ? isNull(schema.anomalies.environmentId)
      : eq(schema.anomalies.environmentId, environmentId);
  const rows = await db
    .select()
    .from(schema.anomalies)
    .where(
      and(
        eq(schema.anomalies.systemId, systemId),
        eq(schema.anomalies.configurationId, configurationId),
        envPredicate,
        fieldPath === undefined ? undefined : eq(schema.anomalies.fieldPath, fieldPath),
        eq(schema.anomalies.kind, "drift"),
        isDetectorRow(),
      ),
    );
  return groupDetectorRows(rows);
}

export interface EvaluateDriftInput {
  db: SafeDatabase<typeof schema>;
  logger: Logger;
  catalogClient: InferClient<typeof CatalogApi>;
  /** The "Metric anomaly" problem handle confirmed and recovered anomalies are reported to. */
  problems: AnomalyProblems;
  signalService?: SignalService;
  /**
   * Router-level anomaly list cache. Dropped after every write so a dashboard
   * refetching in response to `ANOMALY_STATE_CHANGED` does not read the
   * pre-transition list back out of the 15s cache.
   */
  routerCache?: AnomalyCacheInvalidator;
  systemId: string;
  configurationId: string;
  /**
   * Environment this drift was evaluated for (per-environment fan-out).
   * null = the env-less slice (no environment membership). The analyzer's
   * per-env loop threads it so the drift row is located/created by
   * `(systemId, configurationId, environmentId, fieldPath, kind)` - a drift for
   * this check in env A is a distinct row from env B, mirroring the spike
   * detector and the per-env baseline.
   */
  environmentId: string | null;
  fieldPath: string;
  baseline: FieldBaseline;
  /** Direction declared by the schema for this field, if any. */
  schemaDirection?: AnomalyDirection;
  /** Schema-declared sensitivity multiplier (plugin author default). */
  schemaSensitivity?: number;
  /** Schema-declared confirmation window (plugin author default). */
  schemaConfirmationWindow?: number;
  /** Schema-declared drift toggle (plugin author default). */
  schemaDriftEnabled?: boolean;
  /** Schema-declared drift threshold sigma multiplier (plugin author default). */
  schemaDriftThreshold?: number;
  /** Schema-declared practical-significance floor on absolute change. */
  schemaMinAbsoluteDelta?: number;
  /** Schema-declared practical-significance floor on relative change. */
  schemaMinRelativeDelta?: number;
  templateConfig?: AnomalySettings;
  assignmentConfig?: Partial<AnomalySettings>;
  /**
   * Optional batch-preloaded map of existing 'drift' rows keyed by fieldPath for
   * this (system, config, env) slice (see {@link loadExistingDriftRows}). When
   * provided, the existing-row lookup reads from this map instead of issuing its
   * own per-field SELECT — the baseline analyzer preloads these set-based to
   * avoid an N+1. When omitted (standalone use), evaluateDrift resolves the row
   * itself.
   */
  existingDriftRows?: DetectorRows;
  /**
   * Routes the writes that change the reactive `anomaly` entity (create,
   * confirm, recover, clear) through `handle.mutate` / `handle.remove`.
   * Per-run bookkeeping writes stay plain table writes.
   */
  entityWriter?: AnomalyEntityWriter;
}

/**
 * Drives the drift state machine for a single field at the cadence of the
 * background baseline analyzer. Counterpart to the spike `processCheckCompleted`
 * inline detector — same lifecycle, same `anomalies` table, but `kind = 'drift'`.
 *
 * Idempotent under repeat analyzer runs: if drift is detected and no row exists,
 * a suspicious row is created; subsequent runs increment the count, transition
 * to anomaly when the threshold is reached, and delete/recover when slope falls
 * back inside the band.
 */
export async function evaluateDrift({
  db,
  logger,
  catalogClient,
  problems,
  signalService,
  routerCache,
  systemId,
  configurationId,
  environmentId,
  fieldPath,
  baseline,
  schemaDirection,
  schemaSensitivity,
  schemaConfirmationWindow,
  schemaDriftEnabled,
  schemaDriftThreshold,
  schemaMinAbsoluteDelta,
  schemaMinRelativeDelta,
  templateConfig,
  assignmentConfig,
  existingDriftRows,
  entityWriter = createDirectAnomalyEntityWriter({ db }),
}: EvaluateDriftInput): Promise<void> {
  const config = resolveEffectiveConfig(fieldPath, templateConfig, assignmentConfig, {
    sensitivity: schemaSensitivity,
    confirmationWindow: schemaConfirmationWindow,
    driftEnabled: schemaDriftEnabled,
    driftThreshold: schemaDriftThreshold,
    minAbsoluteDelta: schemaMinAbsoluteDelta,
    minRelativeDelta: schemaMinRelativeDelta,
  });
  const direction = watchedDirection({ kind: "drift", config, schemaDirection });

  // The per-env drift row: from the caller's batch preload (analyzer path), else
  // read here. The env predicate mirrors the per-env baseline lookup so a drift
  // for this check in env A is a distinct row from env B.
  const rows =
    existingDriftRows ??
    (await loadExistingDriftRows({ db, systemId, configurationId, environmentId, fieldPath }));
  const existing = rows.open.get(fieldPath);
  const settled = rows.settled.get(fieldPath);

  if (!direction) {
    // Nobody watches the trend (anymore), so no later run ends its anomaly.
    if (existing) {
      await closeUnwatchedAnomaly({
        row: existing,
        db,
        entityWriter,
        routerCache,
        signalService,
        problems,
        catalogClient,
        logger,
      });
    }
    return;
  }
  if (baseline.sampleCount < DRIFT_MIN_SAMPLES) return;

  const driftResult = detectDrift({
    slope: baseline.trendSlope,
    stdDev: baseline.stdDev,
    sampleCount: baseline.sampleCount,
    direction,
    sensitivity: config.sensitivity,
    threshold: config.driftThreshold,
    mean: baseline.mean,
    minAbsoluteDelta: config.minAbsoluteDelta,
    minRelativeDelta: config.minRelativeDelta,
  });
  const flat = isDriftFlatRelative({
    projectedChange: driftResult.projectedChange,
    mean: baseline.mean,
  });

  // The trend went flat at a new level before the learned period moved past the
  // change. While it stays flat it is no new drift; once the period agrees, the
  // level is forgotten.
  if (settled && !driftResult.drifting) {
    await forgetSettledLevel({ db, ids: settled.ids });
  }
  const drifting = driftResult.drifting && !(settled?.metadata.settledDrift && flat);

  if (drifting) {
    if (!existing) {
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
              fieldPath,
              kind: "drift",
              state: "suspicious",
              direction: driftResult.driftDirection,
              baselineValue: baseline.mean,
              baselineStdDev: baseline.stdDev,
              observedValue: baseline.mean.toString(),
              deviation: driftResult.deviationSigmas,
              suspiciousRunCount: 1,
              confirmationThreshold: DRIFT_CONFIRMATION_THRESHOLD,
            })
            .returning({ id: schema.anomalies.id });
        },
      });

      if (inserted) {
        await routerCache?.invalidateAnomalies();
      }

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
      return;
    }

    if (existing.state === "suspicious") {
      const newCount = existing.suspiciousRunCount + 1;
      if (newCount >= existing.confirmationThreshold) {
        await entityWriter.write({
          id: existing.id,
          apply: async ({ tx }) => {
            await tx
              .update(schema.anomalies)
              .set({
                state: "anomaly",
                confirmedAt: new Date(),
                observedValue: baseline.mean.toString(),
                deviation: driftResult.deviationSigmas,
              })
              .where(eq(schema.anomalies.id, existing.id));
          },
        });
        logger.debug(`Drift confirmed for ${systemId} on ${fieldPath}`);

        await routerCache?.invalidateAnomalies();

        if (signalService) {
          await signalService.broadcast({
            signal: ANOMALY_STATE_CHANGED,
            payload: {
              systemId,
              anomalyId: existing.id,
              newState: "anomaly",
            },
          });
          await signalService.broadcast({
            signal: ANOMALY_TREND_DETECTED,
            payload: {
              systemId,
              anomalyId: existing.id,
              fieldPath,
            },
          });
        }

        await reportAnomalyProblem({
          edge: "drift_confirmed",
          anomalyKind: "drift",
          configurationId,
          startedAt: existing.startedAt,
          systemId,
          environmentId,
          fieldPath,
          observedValue: baseline.mean,
          baselineMean: baseline.mean,
          projectedChange: driftResult.projectedChange,
          catalogClient,
          problems,
          logger,
        });
        return;
      }
      await db
        .update(schema.anomalies)
        .set({
          suspiciousRunCount: newCount,
          observedValue: baseline.mean.toString(),
          deviation: driftResult.deviationSigmas,
        })
        .where(eq(schema.anomalies.id, existing.id));
      return;
    }

    if (existing.state === "anomaly") {
      // PART A (drift self-resolution): the slope-based detector still reports
      // drift because the 7-day window straddles the old and new regimes, but
      // if the *projected change relative to the (new) mean* has gone flat for
      // several consecutive analyzer runs, the metric has settled at its new
      // level — resolve independently of the slow window catching up. The
      // run-count lives on the row's metadata (shared Postgres) so it survives
      // across whichever pod claims the analyzer job.
      const metadata = (existing.metadata ?? {}) as AnomalyMetadata;
      const stableDriftRunCount = flat
        ? (metadata.stableDriftRunCount ?? 0) + 1
        : 0;

      if (stableDriftRunCount >= STABLE_DRIFT_RESOLUTION_RUN_COUNT) {
        await entityWriter.write({
          id: existing.id,
          apply: async ({ tx }) => {
            await tx
              .update(schema.anomalies)
              .set({
                state: "recovered",
                recoveredAt: new Date(),
                observedValue: baseline.mean.toString(),
                deviation: driftResult.deviationSigmas,
                metadata: { ...metadata, stableDriftRunCount: 0, settledDrift: true },
              })
              .where(eq(schema.anomalies.id, existing.id));
          },
        });
        await forgetSettledLevel({ db, ids: settled?.ids ?? [] });
        logger.debug(
          `Drift self-resolved (settled at new level) for ${systemId} on ${fieldPath}`,
        );

        await routerCache?.invalidateAnomalies();

        if (signalService) {
          await signalService.broadcast({
            signal: ANOMALY_STATE_CHANGED,
            payload: {
              systemId,
              anomalyId: existing.id,
              newState: "recovered",
            },
          });
        }

        await reportAnomalyProblem({
          edge: "drift_recovered",
          anomalyKind: "drift",
          configurationId,
          startedAt: existing.startedAt,
          systemId,
          environmentId,
          fieldPath,
          observedValue: baseline.mean,
          baselineMean: baseline.mean,
          catalogClient,
          problems,
          logger,
        });
        return;
      }

      await db
        .update(schema.anomalies)
        .set({
          observedValue: baseline.mean.toString(),
          deviation: driftResult.deviationSigmas,
          metadata: { ...metadata, stableDriftRunCount },
        })
        .where(eq(schema.anomalies.id, existing.id));
      return;
    }

    return;
  }

  // Not drifting now.
  if (!existing) return;

  if (existing.state === "suspicious") {
    await entityWriter.remove({
      id: existing.id,
      apply: async ({ tx }) => {
        await tx
          .delete(schema.anomalies)
          .where(eq(schema.anomalies.id, existing.id));
      },
    });

    // A cleared suspicion is a dashboard-visible state going away, so it needs
    // the same cache-drop + signal every other transition does — otherwise the
    // "Suspicious behavior" badge/signal sticks around until an incidental
    // refetch.
    await routerCache?.invalidateAnomalies();

    if (signalService) {
      await signalService.broadcast({
        signal: ANOMALY_STATE_CHANGED,
        payload: {
          systemId,
          anomalyId: existing.id,
          newState: "cleared",
        },
      });
    }
    return;
  }

  if (existing.state === "anomaly") {
    await entityWriter.write({
      id: existing.id,
      apply: async ({ tx }) => {
        await tx
          .update(schema.anomalies)
          .set({
            state: "recovered",
            recoveredAt: new Date(),
            observedValue: baseline.mean.toString(),
            suppressedAt: null,
            suppressedValue: null,
            suppressedBaseline: null,
          })
          .where(eq(schema.anomalies.id, existing.id));
      },
    });
    logger.debug(`Drift recovered for ${systemId} on ${fieldPath}`);

    await routerCache?.invalidateAnomalies();

    if (signalService) {
      await signalService.broadcast({
        signal: ANOMALY_STATE_CHANGED,
        payload: {
          systemId,
          anomalyId: existing.id,
          newState: "recovered",
        },
      });
    }

    await reportAnomalyProblem({
      edge: "drift_recovered",
      anomalyKind: "drift",
      configurationId,
      startedAt: existing.startedAt,
      systemId,
      environmentId,
      fieldPath,
      observedValue: baseline.mean,
      baselineMean: baseline.mean,
      catalogClient,
      problems,
      logger,
    });
  }
}
