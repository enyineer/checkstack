/**
 * Keeps the recurring jobs and the open problems of health checks in line with
 * what the checks are set to do.
 *
 * Every pull check is scheduled as ONE recurring job per
 * `(configId, systemId, environmentId)` slice (env-less runs use the bare
 * `(configId, systemId)` form). Which slices exist depends on the assignment,
 * the check and the system's environments in the catalog. This module computes
 * the DESIRED jobs from the durable tables + current membership and converges
 * the queue's ACTUAL jobs toward them (schedule missing, cancel orphans,
 * reschedule interval changes), and closes the problems of slices nothing
 * checks anymore: no run will ever clear those.
 *
 * It runs at boot, every minute (`reconcileJob`), and scoped to the affected
 * systems right after a change: an assignment or configuration write
 * (`config-mutations.ts`), an automation toggle, and a change of a system's
 * environments (`catalog-changes.ts`). The periodic run is what makes it
 * self-healing: a lost event, a failed read or a queue that lost its data costs
 * at most a minute.
 *
 * The catalog client it is given remembers each system's environments
 * (`trackSystemEnvironments`), so a reconcile also updates the status of a
 * system that joined or left one.
 *
 * A failed read is never "nothing there": when the catalog or the database does
 * not answer, the reconcile throws before it changed anything and the next run
 * tries again.
 *
 * Scale-correctness (state-and-scale): desired state derives entirely from
 * Postgres (`system_health_checks`, `health_check_configurations`,
 * `health_check_runs`) + the catalog membership RPC, so every pod computes the
 * same plan. A full reconcile takes the `health:reconcile` advisory lock so only
 * one pod mutates the schedule at a time. The queue and the open problems are
 * read BEFORE the desired state: a job or problem created meanwhile is not in
 * the plan, so it is never cancelled or closed by an older view.
 */
import { eq, and, inArray, max } from "drizzle-orm";
import type { AdvisoryLockService, JobDefinition, SafeDatabase } from "@checkstack/backend-api";
import {
  isPushStrategy,
  type HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import { extractErrorMessage, type InferClient, type Logger } from "@checkstack/common";
import type { CatalogApi, Environment } from "@checkstack/catalog-common";
import type { HealthCheckProblemKey } from "@checkstack/healthcheck-common";
import { healthCheckConfigurations, systemHealthChecks, healthCheckRuns } from "./schema";
import * as schema from "./schema";
import { resolveRunSlices, resolveWatchedEnvironmentIds } from "./effective-environments";
import { computeScheduleJitterSeconds } from "./schedule-jitter";
import { getHealthProblemHandle } from "./problem-reporter";
import { reconcileJob } from "./jobs";
import {
  scheduleHealthCheck,
  encodeHealthCheckJobId,
  decodeHealthCheckJobId,
  HEALTH_CHECK_QUEUE,
  HEALTH_CHECK_JOB_PREFIX,
  type HealthCheckJobPayload,
} from "./queue-executor";

type Db = SafeDatabase<typeof schema>;
type CatalogClient = Pick<InferClient<typeof CatalogApi>, "listEnvironments">;

/** A recurring job the reconciler wants to exist. */
export interface DesiredJob {
  jobId: string;
  payload: HealthCheckJobPayload;
  intervalSeconds: number;
  /** Key for the deterministic first-fire jitter (per env slice). */
  jitterKey: string;
}

export interface ReconcilePlan {
  /** Desired jobs that do not exist yet - schedule them (with jitter). */
  toSchedule: DesiredJob[];
  /** Actual jobIds not desired anymore - cancel them. */
  toCancel: string[];
  /** Desired jobs that exist but whose interval changed - reschedule them. */
  toReschedule: DesiredJob[];
}

/**
 * Pure diff: given the desired jobs and the actual recurring jobs (with their
 * current intervals), decide what to schedule / cancel / reschedule.
 *
 * `inScope` limits cancellation to the jobs this run knows the desired state
 * of: a system-scoped run must not touch another system's jobs.
 */
export function planReconcile(props: {
  desired: DesiredJob[];
  actualJobIds: Set<string>;
  actualIntervalsById: Map<string, number>;
  inScope: (jobId: string) => boolean;
}): ReconcilePlan {
  const { desired, actualJobIds, actualIntervalsById, inScope } = props;
  const desiredById = new Map(desired.map((d) => [d.jobId, d]));

  const toSchedule: DesiredJob[] = [];
  const toReschedule: DesiredJob[] = [];
  for (const job of desired) {
    if (!actualJobIds.has(job.jobId)) {
      toSchedule.push(job);
    } else if (actualIntervalsById.get(job.jobId) !== job.intervalSeconds) {
      // Interval changed - reschedule (scheduleRecurring updates in place). Only
      // when it actually differs, so we don't reset a job's fire phase every run.
      toReschedule.push(job);
    }
  }

  const toCancel = [...actualJobIds].filter(
    (jobId) =>
      jobId.startsWith(HEALTH_CHECK_JOB_PREFIX) &&
      !desiredById.has(jobId) &&
      inScope(jobId),
  );

  return { toSchedule, toCancel, toReschedule };
}

/** An assignment with the runs it fans out into now. */
interface AssignmentSlices {
  systemId: string;
  configId: string;
  strategyId: string;
  interval: number;
  enabled: boolean;
  paused: boolean;
  /** Environment ids (`null`: without one) the assignment runs for. */
  environmentIds: (string | null)[];
  /** Those that the core or an assigned satellite really runs. */
  watchedEnvironmentIds: Set<string | null>;
}

/**
 * Every assignment (of `systemIds`, or all) with its current slices, disabled
 * and paused ones included. Two reads, whatever the number of systems. Throws
 * when one fails.
 */
async function loadAssignmentSlices({
  db,
  catalogClient,
  systemIds,
}: {
  db: Db;
  catalogClient: CatalogClient;
  systemIds: readonly string[] | undefined;
}): Promise<AssignmentSlices[]> {
  const rows = await db
    .select({
      systemId: systemHealthChecks.systemId,
      configId: healthCheckConfigurations.id,
      strategyId: healthCheckConfigurations.strategyId,
      interval: healthCheckConfigurations.intervalSeconds,
      paused: healthCheckConfigurations.paused,
      enabled: systemHealthChecks.enabled,
      environmentIds: systemHealthChecks.environmentIds,
      includeLocal: systemHealthChecks.includeLocal,
      satelliteIds: systemHealthChecks.satelliteIds,
      satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
    })
    .from(systemHealthChecks)
    .innerJoin(
      healthCheckConfigurations,
      eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
    )
    .where(systemIds ? inArray(systemHealthChecks.systemId, [...systemIds]) : undefined);
  if (rows.length === 0) return [];

  const membershipBySystem = new Map<string, Environment[]>();
  for (const environment of await catalogClient.listEnvironments()) {
    for (const systemId of environment.systemIds) {
      const membership = membershipBySystem.get(systemId);
      if (membership) membership.push(environment);
      else membershipBySystem.set(systemId, [environment]);
    }
  }

  return rows.map(
    ({ environmentIds, includeLocal, satelliteIds, satelliteEnvironmentIds, ...row }) => {
      const membership = membershipBySystem.get(row.systemId) ?? [];
      return {
        ...row,
        environmentIds: resolveRunSlices({ environmentIds, membership }).map(
          (slice) => slice?.id ?? null,
        ),
        watchedEnvironmentIds: resolveWatchedEnvironmentIds({
          environmentIds,
          includeLocal,
          satelliteIds,
          satelliteEnvironmentIds,
          membership,
        }),
      };
    },
  );
}

/**
 * The recurring jobs the assignments need. A push check is called by its job:
 * it has no recurring probe job. A paused check keeps its job (the executor
 * skips the tick), so resuming it does not change when it runs.
 */
function desiredJobsOf({
  assignments,
  registry,
}: {
  assignments: readonly AssignmentSlices[];
  registry: HealthCheckRegistry;
}): DesiredJob[] {
  return assignments
    .filter(
      ({ enabled, strategyId }) =>
        enabled && !isPushStrategy({ strategy: registry.getStrategy(strategyId) }),
    )
    .flatMap(({ configId, systemId, interval, environmentIds }) =>
      environmentIds.map((environmentId) => {
        const payload = { configId, systemId, environmentId };
        const jobId = encodeHealthCheckJobId(payload);
        return { jobId, payload, intervalSeconds: interval, jitterKey: jobId };
      }),
    );
}

/** Why nothing checks this slice anymore, or `undefined` when something does. */
function whyNotChecked({
  assignment,
  environmentId,
}: {
  assignment: AssignmentSlices | undefined;
  environmentId: string | null;
}): string | undefined {
  if (!assignment) return "No longer checked: the health check was removed from the system";
  if (!assignment.enabled) return "No longer checked: the health check is turned off for the system";
  if (assignment.paused) return "No longer checked: the health check is paused";
  if (assignment.watchedEnvironmentIds.has(environmentId)) return undefined;
  return environmentId === null
    ? "No longer checked: the health check now runs per environment"
    : "No longer checked: the health check does not run for this environment anymore";
}

async function listOpenProblemKeys({
  systemIds,
}: {
  systemIds: readonly string[] | undefined;
}): Promise<HealthCheckProblemKey[]> {
  const keys = (await getHealthProblemHandle()?.listActiveKeys()) ?? [];
  return systemIds ? keys.filter((key) => systemIds.includes(key.systemId)) : keys;
}

const assignmentId = (args: { configId: string; systemId: string }): string =>
  encodeHealthCheckJobId({ configId: args.configId, systemId: args.systemId, environmentId: null });

/**
 * Close the open problems of slices nothing checks anymore. Best-effort per
 * problem: the periodic reconcile tries a failed one again.
 */
async function closeUnwatched({
  openProblems,
  assignments,
  logger,
}: {
  openProblems: readonly HealthCheckProblemKey[];
  assignments: readonly AssignmentSlices[];
  logger: Logger;
}): Promise<void> {
  const handle = getHealthProblemHandle();
  if (!handle || openProblems.length === 0) return;
  const byId = new Map(assignments.map((assignment) => [assignmentId(assignment), assignment]));
  for (const key of openProblems) {
    const reason = whyNotChecked({
      assignment: byId.get(assignmentId({ configId: key.configurationId, systemId: key.systemId })),
      environmentId: key.environmentId,
    });
    if (!reason) continue;
    try {
      await handle.closeActive({ key, reason });
    } catch (error) {
      logger.warn(
        `Could not close the problem of check ${key.configurationId} on ${key.systemId}`,
        error,
      );
    }
  }
}

/**
 * Close the problems a change left without a check (a pause, for example),
 * without waiting for the next reconcile. Throws when a read fails.
 */
export async function closeUnwatchedHealthCheckProblems({
  db,
  catalogClient,
  logger,
  systemIds,
}: {
  db: Db;
  catalogClient: CatalogClient;
  logger: Logger;
  systemIds: readonly string[];
}): Promise<void> {
  const openProblems = await listOpenProblemKeys({ systemIds });
  if (openProblems.length === 0) return;
  const assignments = await loadAssignmentSlices({ db, catalogClient, systemIds });
  await closeUnwatched({ openProblems, assignments, logger });
}

/**
 * Compute the startDelay for a newly-scheduled job: keep an in-flight cadence by
 * waiting out the remainder of the interval since the slice's last run, then add
 * the deterministic de-clustering jitter. Overdue slices (no recent run) fire
 * after just the jitter. A last run in the future (the clock was set back, or a
 * satellite's clock is ahead) counts as one from now: the wait is never longer
 * than the interval.
 */
export function computeStartDelay(props: {
  intervalSeconds: number;
  lastRun: Date | undefined;
  jitterKey: string;
  now: number;
}): number {
  const { intervalSeconds, lastRun, jitterKey, now } = props;
  let startDelay = 0;
  if (lastRun) {
    const elapsed = Math.max(0, Math.floor((now - lastRun.getTime()) / 1000));
    if (elapsed < intervalSeconds) startDelay = intervalSeconds - elapsed;
  }
  return startDelay + computeScheduleJitterSeconds({ key: jitterKey, intervalSeconds });
}

/** The last run of each slice of these jobs' checks, by job id. */
async function loadLastRuns({
  db,
  jobs,
}: {
  db: Db;
  jobs: readonly DesiredJob[];
}): Promise<Map<string, Date>> {
  const lastRunByJobId = new Map<string, Date>();
  if (jobs.length === 0) return lastRunByJobId;
  const rows = await db
    .select({
      systemId: healthCheckRuns.systemId,
      configurationId: healthCheckRuns.configurationId,
      environmentId: healthCheckRuns.environmentId,
      maxTimestamp: max(healthCheckRuns.timestamp),
    })
    .from(healthCheckRuns)
    .where(
      and(
        inArray(healthCheckRuns.systemId, [...new Set(jobs.map((job) => job.payload.systemId))]),
        inArray(healthCheckRuns.configurationId, [
          ...new Set(jobs.map((job) => job.payload.configId)),
        ]),
      ),
    )
    .groupBy(
      healthCheckRuns.systemId,
      healthCheckRuns.configurationId,
      healthCheckRuns.environmentId,
    );
  for (const row of rows) {
    if (!row.maxTimestamp) continue;
    lastRunByJobId.set(
      encodeHealthCheckJobId({
        configId: row.configurationId,
        systemId: row.systemId,
        environmentId: row.environmentId,
      }),
      row.maxTimestamp,
    );
  }
  return lastRunByJobId;
}

export interface ReconcileDeps {
  db: Db;
  queueManager: QueueManager;
  catalogClient: CatalogClient;
  logger: Logger;
  /** Decides which checks are push (never scheduled). */
  registry: HealthCheckRegistry;
}

/**
 * Converge the recurring jobs and open problems toward what the checks are set
 * to do. Pass `systemIds` to reconcile just those systems; omit it for a full
 * reconcile.
 */
export async function reconcileHealthCheckJobs(
  props: ReconcileDeps & {
    advisoryLock?: AdvisoryLockService;
    systemIds?: readonly string[];
    now?: number;
  },
): Promise<void> {
  const { db, queueManager, catalogClient, logger, registry, advisoryLock, systemIds, now } = props;
  if (systemIds?.length === 0) return;

  const inScope = (jobId: string): boolean => {
    if (!systemIds) return true;
    const slice = decodeHealthCheckJobId(jobId);
    return slice !== null && systemIds.includes(slice.systemId);
  };

  const run = async (): Promise<void> => {
    const openProblems = await listOpenProblemKeys({ systemIds });
    const queue =
      queueManager.getQueue<HealthCheckJobPayload>(HEALTH_CHECK_QUEUE);
    const actualJobIds = new Set(await queue.listRecurringJobs());
    const actualIntervalsById = new Map<string, number>();
    for (const jobId of actualJobIds) {
      if (!jobId.startsWith(HEALTH_CHECK_JOB_PREFIX) || !inScope(jobId)) continue;
      const details = await queue.getRecurringJobDetails({ jobId });
      const interval = details?.intervalSeconds;
      if (typeof interval === "number") actualIntervalsById.set(jobId, interval);
    }

    const assignments = await loadAssignmentSlices({ db, catalogClient, systemIds });
    const desired = desiredJobsOf({ assignments, registry });
    const plan = planReconcile({ desired, actualJobIds, actualIntervalsById, inScope });

    const toWrite = [...plan.toSchedule, ...plan.toReschedule];
    const lastRunByJobId = await loadLastRuns({ db, jobs: toWrite });
    const stampNow = now ?? Date.now();
    for (const job of toWrite) {
      await scheduleHealthCheck({
        queueManager,
        payload: job.payload,
        intervalSeconds: job.intervalSeconds,
        startDelay: computeStartDelay({
          intervalSeconds: job.intervalSeconds,
          lastRun: lastRunByJobId.get(job.jobId),
          jitterKey: job.jitterKey,
          now: stampNow,
        }),
        logger,
      });
    }
    for (const jobId of plan.toCancel) {
      await queue.cancelRecurring({ jobId });
      logger.debug(`Reconcile: canceled orphaned job ${jobId}`);
    }
    await closeUnwatched({ openProblems, assignments, logger });

    logger.debug(
      `Reconcile${systemIds ? ` [${systemIds.length} system(s)]` : ""}: ` +
        `${plan.toSchedule.length} scheduled, ${plan.toReschedule.length} rescheduled, ` +
        `${plan.toCancel.length} canceled (${desired.length} desired)`,
    );
  };

  // A full reconcile mutates the whole schedule - serialize across pods. A
  // system-scoped one touches only its systems' jobs (jobId-keyed, idempotent),
  // so it needs no cluster lock.
  await (!systemIds && advisoryLock
    ? advisoryLock.withXactLock({ key: "health:reconcile", fn: run })
    : run());
}

/**
 * Reconcile right after a committed change. Best-effort: the change is saved,
 * so a failure here must not fail it; the periodic reconcile catches up.
 */
export async function reconcileAfterChange(
  props: ReconcileDeps & { systemIds: readonly string[] },
): Promise<void> {
  try {
    await reconcileHealthCheckJobs(props);
  } catch (error) {
    props.logger.warn(
      `Could not update the health check schedule after a change; the next reconcile does: ${extractErrorMessage(error, "unknown")}`,
    );
  }
}

/** The periodic full reconcile, for `env.registerJob`. */
export function createReconcileJob(
  deps: Omit<ReconcileDeps, "logger"> & { advisoryLock: AdvisoryLockService },
): JobDefinition {
  return {
    ...reconcileJob,
    run: ({ logger }) => reconcileHealthCheckJobs({ ...deps, logger }),
  };
}
