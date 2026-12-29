import type { JobDefinition, SafeDatabase } from "@checkstack/backend-api";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { withScopedTransaction } from "@checkstack/backend-api";
import { baselineAnalyzerJob } from "../jobs";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { CacheProvider } from "@checkstack/cache-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { AnomalyProblems } from "../problems";
import { countLabel, type InferClient, type Logger } from "@checkstack/common";
import type { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  ANOMALY_BASELINE_UPDATED,
  computeDominance,
  computeLinearRegressionSlope,
  computeMean,
  computeStdDev,
  baselineWindowMs,
  collectorFieldPath,
  collectorPathOwner,
  type FieldBaseline,
} from "@checkstack/anomaly-common";
import type { SignalService } from "@checkstack/signal-common";
import { z } from "zod";
import * as schema from "../schema";
import {
  AnomalyService,
  anomalyAssignmentKey,
  parseAnomalyAssignmentKey,
  type LoadedAnomalySettings,
} from "../service";
import {
  instancesByType,
  lookupSchemaInfo,
  readCollectorFields,
  type CollectorFields,
  type FieldValue,
} from "../collector-fields";
import { evaluateDrift, loadExistingDriftRows } from "../drift-evaluator";
import {
  removeExpiredAnomalies,
  settleOpenAnomalies,
  type AnomalyLifecycleDeps,
} from "../open-anomalies";
import { createDirectAnomalyEntityWriter, type AnomalyEntityWriter } from "../anomaly-entity";
import type { AnomalyCacheInvalidator } from "../router-cache";

/**
 * Stored run results (`HealthCheckRunResult`) span every past version of the
 * run shape, so the analyzer reads only the fields it uses, each on its own: a
 * field that is missing or malformed reads as absent instead of dropping the
 * whole run.
 */
const RunResultRecordSchema = z.record(z.string(), z.unknown());

/** Minimum data points required before any baseline is persisted (cold start). */
const MIN_BASELINE_SAMPLES = 24;

/** The hourly baseline analyzer, for `env.registerJob`. */
export function createBaselineAnalyzerJob({
  db,
  cache,
  logger,
  healthCheckClient,
  signalService,
  catalogClient,
  problems,
  collectorRegistry,
  routerCache,
  entityWriter = createDirectAnomalyEntityWriter({ db }),
}: {
  db: SafeDatabase<typeof schema>;
  cache: CacheProvider;
  logger: Logger;
  healthCheckClient: InferClient<typeof HealthCheckApi>;
  signalService?: SignalService;
  catalogClient: InferClient<typeof CatalogApi>;
  /** The "Metric anomaly" problem handle confirmed and recovered anomalies are reported to. */
  problems: AnomalyProblems;
  collectorRegistry: CollectorRegistry;
  /** Dropped by the drift evaluator after every anomaly-row write. */
  routerCache?: AnomalyCacheInvalidator;
  /** Routes drift writes that change the `anomaly` entity through it. */
  entityWriter?: AnomalyEntityWriter;
}): JobDefinition {
  const anomalyService = new AnomalyService(db);
  const lifecycle: AnomalyLifecycleDeps = {
    db,
    entityWriter,
    routerCache,
    signalService,
    problems,
    catalogClient,
    logger,
  };

  return {
    ...baselineAnalyzerJob,
    run: async () => {
      logger.debug("Running anomaly baseline analyzer background job...");

      const startedAt = new Date();

      // Pure-DB reads, in one scoped transaction. A failure stops the run (the
      // job retries): without the settings, values nobody watches would be
      // evaluated and anomalies would be learned over the wrong period.
      const settings = await withScopedTransaction({
        db,
        run: (tx) => anomalyService.loadAnomalySettings({ runner: tx }),
      });
      if (settings.unreadable.size > 0) {
        logger.warn(
          `The anomaly settings of ${countLabel({ count: settings.unreadable.size, singular: "health check" })} cannot be read, skipping: ${[...settings.unreadable].join(", ")}`,
        );
      }

      const activeAssignments = await healthCheckClient.getRunsForAnalysis({
        ...learningPeriods({ settings, now: startedAt }),
        limitPerAssignment: 200,
        sample: "even",
      });

      /** The check items each active slice measures, by {@link sliceKey}. */
      const measuredItems = new Map<string, Set<string>>();
      /** Active slices with a run in the learned period, and their assignments. */
      const running = new Set<string>();
      const activeKeys = new Set(
        activeAssignments.map((assignment) => assignmentKey(assignment)),
      );

      for (const assignment of activeAssignments) {
        if (settings.unreadable.has(assignment.configurationId)) continue;
        // Per-assignment configuration comes from the batch preload above,
        // reused across every per-environment fan-out within this assignment.
        // A missing record means the defaults.
        const templateConfig = settings.templates.get(assignment.configurationId);
        const assignmentConfig = settings.assignments.get(
          anomalyAssignmentKey(assignment.systemId, assignment.configurationId),
        );

        // Fan out per environment so each env gets its own baseline. `null`
        // is the env-less slice (no environment membership) — preserved as a
        // distinct group so the pre-feature cross-env baseline survives as the
        // env-less row. Maps preserve insertion order, and getRunsForAnalysis
        // returns runs DESC by timestamp, so the first env we encounter leads
        // the iteration; ordering across envs is not significant.
        const runsByEnv = groupRunsByEnvironment(assignment.runs);

        for (const [environmentId, envRuns] of runsByEnv) {
          running.add(assignmentKey(assignment));
          running.add(sliceKey({ ...assignment, environmentId }));
          const fieldValues: Record<string, FieldValue[]> = {};
          const fieldCollectorIds: Record<string, string> = {};
          const fieldNames: Record<string, string> = {};

          // The newest run that got as far as the check items says which items
          // the check has now. Older runs may hold items that were removed.
          const itemsPerRun = envRuns.map((run) => readRunItems(run.result));
          const current = instancesByType(itemsPerRun.find((items) => items.length > 0) ?? []);

          // `getRunsForAnalysis` returns runs in DESCENDING timestamp order.
          // Iterate in reverse so per-field arrays end up chronologically
          // ascending — a property the regression slope relies on.
          for (let i = envRuns.length - 1; i >= 0; i--) {
            const row = envRuns[i];
            if (!row.result) continue;

            const parsed = RunResultRecordSchema.safeParse(row.result);
            if (!parsed.success) continue;
            const result = parsed.data;

            if (typeof result.latencyMs === "number") {
              const fullPath = "latencyMs";
              if (!fieldValues[fullPath]) fieldValues[fullPath] = [];
              fieldValues[fullPath].push(result.latencyMs);
            }

            const items = itemsPerRun[i] ?? [];
            const inThisRun = instancesByType(items);
            for (const { instanceId, collectorId, values } of items) {
              const instances = current.get(collectorId);
              if (!instances) continue;
              const several = instances.size > 1;
              // Values of another item belong to this one only when it replaced
              // the other: both were the single item of their type.
              const replaced = !several && inThisRun.get(collectorId)?.size === 1;
              if (!instances.has(instanceId) && !replaced) continue;

              for (const { fieldName, value } of values) {
                const fullPath = collectorFieldPath({
                  collectorId,
                  instanceId: several ? instanceId : undefined,
                  fieldName,
                });
                if (!fieldValues[fullPath]) fieldValues[fullPath] = [];
                fieldValues[fullPath].push(value);
                fieldCollectorIds[fullPath] = collectorId;
                fieldNames[fullPath] = fieldName;
              }
            }
          }

          if (current.size > 0) {
            const owners = new Set(
              [...current].flatMap(([collectorId, instances]) =>
                [...instances].map((instanceId) =>
                  collectorPathOwner({
                    fieldPath: collectorFieldPath({
                      collectorId,
                      instanceId: instances.size > 1 ? instanceId : undefined,
                      fieldName: "",
                    }),
                  }),
                ),
              ),
            );
            measuredItems.set(sliceKey({ ...assignment, environmentId }), owners);
            await removeStaleBaselines({
              db,
              systemId: assignment.systemId,
              configurationId: assignment.configurationId,
              environmentId,
              owners,
            });
          }

          // Pass 1 (pure CPU): compute each field's baseline stats and collect
          // one insert row per qualifying field. Nothing touches the DB here.
          const baselineRows: (typeof schema.anomalyBaselines.$inferInsert)[] =
            [];
          const perField: Array<{
            path: string;
            baseline: {
              mean: number;
              stdDev: number;
              trendSlope: number;
              dominantValue: string | undefined;
              dominantRatio: number | undefined;
              sampleCount: number;
              computedAt: Date;
            };
            isNumeric: boolean;
            collectorId: string | undefined;
            fieldName: string | undefined;
          }> = [];

          for (const [path, values] of Object.entries(fieldValues)) {
            if (values.length < MIN_BASELINE_SAMPLES) continue;

            let mean = 0;
            let stdDev = 0;
            let trendSlope = 0;
            let dominantValue: string | undefined;
            let dominantRatio: number | undefined;
            const isNumeric = typeof values[0] === "number";

            if (isNumeric) {
              const numValues = values as number[];
              mean = computeMean(numValues);
              stdDev = computeStdDev(numValues);
              trendSlope = computeLinearRegressionSlope(numValues);
            }

            const dom = computeDominance(values);
            if (dom.dominantValue !== undefined) {
              dominantValue = String(dom.dominantValue);
              dominantRatio = dom.dominantRatio;
            }

            const baseline = {
              mean,
              stdDev,
              trendSlope,
              dominantValue,
              dominantRatio,
              sampleCount: values.length,
              computedAt: new Date(),
            };

            baselineRows.push({
              systemId: assignment.systemId,
              configurationId: assignment.configurationId,
              environmentId,
              fieldPath: path,
              mean: baseline.mean,
              stdDev: baseline.stdDev,
              trendSlope: baseline.trendSlope,
              sampleCount: baseline.sampleCount,
              computedAt: baseline.computedAt,
              dominantValue: baseline.dominantValue ?? null,
              dominantRatio: baseline.dominantRatio ?? null,
            });
            perField.push({
              path,
              baseline,
              isNumeric,
              collectorId: fieldCollectorIds[path],
              fieldName: fieldNames[path],
            });
          }

          if (baselineRows.length === 0) continue;

          // Batch fix: ONE multi-row `INSERT ... ON CONFLICT DO UPDATE` per env
          // (was one upsert per field). `excluded.*` writes each row's
          // freshly-computed value, so the per-row result is identical to the
          // previous single-row upserts.
          await db
            .insert(schema.anomalyBaselines)
            .values(baselineRows)
            .onConflictDoUpdate({
              target: [
                schema.anomalyBaselines.systemId,
                schema.anomalyBaselines.configurationId,
                schema.anomalyBaselines.environmentId,
                schema.anomalyBaselines.fieldPath,
              ],
              set: {
                mean: sql`excluded.mean`,
                stdDev: sql`excluded.std_dev`,
                trendSlope: sql`excluded.trend_slope`,
                sampleCount: sql`excluded.sample_count`,
                computedAt: sql`excluded.computed_at`,
                dominantValue: sql`excluded.dominant_value`,
                dominantRatio: sql`excluded.dominant_ratio`,
              },
            });

          // Per-field cache write + baseline-updated signal. These are NOT DB
          // ops (cache / event bus), so they stay out of any transaction.
          for (const f of perField) {
            // Cache key mirrors the detector's lookup, including the env slice
            // so a per-env baseline never shadows another env's cached entry.
            const cacheKey = `baseline:${assignment.configurationId}:${assignment.systemId}:${environmentId ?? "<none>"}:${f.path}`;
            await cache.set(
              { key: cacheKey, value: {
                ...f.baseline,
                computedAt: f.baseline.computedAt.toISOString(),
              }, ttlMs: 1000 * 60 * 60 * 24 },
            );

            if (signalService && f.isNumeric) {
              await signalService.broadcast({
                signal: ANOMALY_BASELINE_UPDATED,
                payload: {
                  systemId: assignment.systemId,
                  configurationId: assignment.configurationId,
                  environmentId,
                  fieldPath: f.path,
                  mean: f.baseline.mean,
                  stdDev: f.baseline.stdDev,
                  sampleCount: f.baseline.sampleCount,
                },
              });
            }
          }

          // Batch fix: preload ALL existing 'drift' rows for this env ONCE
          // (was one SELECT per field inside evaluateDrift — an N+1). Each field
          // is a distinct fieldPath, so the map read is equivalent to a fresh
          // per-field query.
          const existingDriftRows = await loadExistingDriftRows({
            db,
            systemId: assignment.systemId,
            configurationId: assignment.configurationId,
            environmentId,
          });

          // Drift evaluation runs only for numeric fields scoped to a collector
          // (the path layout `collectors.${id}.${field}`). Run-level fields like
          // `latencyMs` are skipped because we have no schema-declared direction
          // for them.
          for (const f of perField) {
            if (!f.isNumeric) continue;
            if (!f.collectorId || !f.fieldName) continue;

            const schemaInfo = lookupSchemaInfo({
              collectorRegistry,
              collectorId: f.collectorId,
              fieldName: f.fieldName,
            });

            const baselineDto: FieldBaseline = {
              ...f.baseline,
              computedAt: f.baseline.computedAt.toISOString(),
            };

            await evaluateDrift({
              db,
              logger,
              catalogClient,
              problems,
              signalService,
              routerCache,
              systemId: assignment.systemId,
              configurationId: assignment.configurationId,
              environmentId,
              fieldPath: f.path,
              baseline: baselineDto,
              schemaDirection: schemaInfo.direction,
              schemaSensitivity: schemaInfo.sensitivity,
              schemaConfirmationWindow: schemaInfo.confirmationWindow,
              schemaDriftEnabled: schemaInfo.driftEnabled,
              schemaDriftThreshold: schemaInfo.driftThreshold,
              schemaMinAbsoluteDelta: schemaInfo.minAbsoluteDelta,
              schemaMinRelativeDelta: schemaInfo.minRelativeDelta,
              templateConfig,
              assignmentConfig,
              existingDriftRows,
              entityWriter,
            });
          }
        }
      }

      // Backstop for everything no run can end: detection that was turned off,
      // checks and check items that are gone.
      await settleOpenAnomalies({
        ...lifecycle,
        collectorRegistry,
        loadSettings: async () => settings,
        isMeasured: (row) => {
          // Opened while this job ran: what it knows may be older.
          if (row.startedAt >= startedAt) return true;
          if (!activeKeys.has(assignmentKey(row))) return false;
          // The check runs, but for a whole period not in this environment.
          if (running.has(assignmentKey(row)) && !running.has(sliceKey(row))) return false;
          const owners = measuredItems.get(sliceKey(row));
          const owner = collectorPathOwner({ fieldPath: row.fieldPath });
          return !owners || !owner || owners.has(owner);
        },
      });
      const { removed } = await removeExpiredAnomalies({ db, routerCache });
      if (removed > 0) {
        logger.debug(
          `Removed ${countLabel({ count: removed, singular: "recovered anomaly", plural: "recovered anomalies" })} from the history`,
        );
      }

      logger.debug("Anomaly baselines successfully recomputed.");
    },
  };
}

const DEFAULT_PERIOD_MS = baselineWindowMs({ window: undefined });

/** The period to learn from: the default, and every check or system that differs. */
export function learningPeriods({
  settings,
  now,
}: {
  settings: Pick<LoadedAnomalySettings, "templates" | "assignments">;
  now: Date;
}): {
  startDate: Date;
  periods: { configurationId: string; systemId?: string; startDate: Date }[];
} {
  const before = (ms: number) => new Date(now.getTime() - ms);
  const periods: ReturnType<typeof learningPeriods>["periods"] = [];
  for (const [configurationId, { baselineWindow }] of settings.templates) {
    const ms = baselineWindowMs({ window: baselineWindow });
    if (ms !== DEFAULT_PERIOD_MS) periods.push({ configurationId, startDate: before(ms) });
  }
  for (const [key, { baselineWindow }] of settings.assignments) {
    if (baselineWindow === undefined) continue;
    periods.push({
      ...parseAnomalyAssignmentKey(key),
      startDate: before(baselineWindowMs({ window: baselineWindow })),
    });
  }
  return { startDate: before(DEFAULT_PERIOD_MS), periods };
}

/** The check items of one stored run, whatever version wrote it. */
function readRunItems(stored: unknown): CollectorFields[] {
  const result = RunResultRecordSchema.safeParse(stored);
  const metadata = RunResultRecordSchema.safeParse(result.data?.metadata);
  const collectors = RunResultRecordSchema.safeParse(metadata.data?.collectors);
  return collectors.success ? readCollectorFields(collectors.data) : [];
}

const assignmentKey = ({
  systemId,
  configurationId,
}: {
  systemId: string;
  configurationId: string;
}) => anomalyAssignmentKey(systemId, configurationId);

const sliceKey = ({
  systemId,
  configurationId,
  environmentId,
}: {
  systemId: string;
  configurationId: string;
  environmentId: string | null;
}) => JSON.stringify([systemId, configurationId, environmentId]);

/**
 * Drop the baselines of check items the check does not have anymore (or keeps
 * under another path since a second item of the type was added), or charts would
 * go on showing them as what is usual.
 */
async function removeStaleBaselines({
  db,
  systemId,
  configurationId,
  environmentId,
  owners,
}: {
  db: SafeDatabase<typeof schema>;
  systemId: string;
  configurationId: string;
  environmentId: string | null;
  owners: ReadonlySet<string>;
}): Promise<void> {
  const stored = await db
    .select({ id: schema.anomalyBaselines.id, fieldPath: schema.anomalyBaselines.fieldPath })
    .from(schema.anomalyBaselines)
    .where(
      and(
        eq(schema.anomalyBaselines.systemId, systemId),
        eq(schema.anomalyBaselines.configurationId, configurationId),
        environmentId === null
          ? isNull(schema.anomalyBaselines.environmentId)
          : eq(schema.anomalyBaselines.environmentId, environmentId),
      ),
    );
  const stale = stored.filter(({ fieldPath }) => {
    const owner = collectorPathOwner({ fieldPath });
    return owner !== "" && !owners.has(owner);
  });
  if (stale.length === 0) return;
  await db.delete(schema.anomalyBaselines).where(
    inArray(
      schema.anomalyBaselines.id,
      stale.map(({ id }) => id),
    ),
  );
}

/**
 * Partition an assignment's runs by `environmentId` so each environment gets
 * its own baseline. `null` (env-less slice) is kept as a distinct key — the
 * pre-feature cross-env baseline survives as the env-less row. A `Map` preserves
 * the first-seen order of environments; ordering across envs is not
 * significant (each env's stats are computed independently), only the
 * chronological order of runs *within* an env group matters, and that is
 * preserved by appending in the same DESC order the upstream query returned.
 */
function groupRunsByEnvironment(
  runs: Array<{ result?: unknown; environmentId: string | null }>,
): Map<
  string | null,
  Array<{ result?: unknown; environmentId: string | null }>
> {
  const groups = new Map<
    string | null,
    Array<{ result?: unknown; environmentId: string | null }>
  >();
  for (const run of runs) {
    const key = run.environmentId ?? null;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push(run);
  }
  return groups;
}
