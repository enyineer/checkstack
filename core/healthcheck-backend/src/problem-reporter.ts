import { and, eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { CollectorRegistry, HealthCheckRegistry } from "@checkstack/healthcheck-backend-api";
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";
import {
  collectorErrorOf,
  CollectorVerdictRecordSchema,
  HEALTH_PROBLEM_TEXT_MAX,
  healthCheckRecoveryMs,
  healthProblemSeverity,
  type HealthCheckProblemCollector,
  type HealthCheckProblemEvidence,
  type HealthCheckProblemKey,
  type HealthCheckStatus,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import * as schema from "./schema";
import { healthCheckConfigurations, systemHealthChecks } from "./schema";
import { summarizeRunFailure } from "./run-failure-summary";
import { checkTarget, envelopeCollectorsFor } from "./run-explanation";
import { buildHealthProblemStory, collectContributedLinks } from "./problem-story";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Health-check problems
//
// Every run of a check on a (system, environment) slice reports that slice's
// condition to the problems platform. The platform owns the lifecycle (open,
// recovering, flapping, close after the recovery time) and the notifications
// (an outbox, idempotent, linking to /problems/:id). The system ROLLUP never
// reports: a fanned-out system's failure is a problem of (check, system, env),
// never of (check, system, null).
//
// State & scale: the problem itself lives in the problems plugin's Postgres
// tables; the handle below is pod-local CODE (the kind registration), set
// identically on every pod at boot.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export type HealthProblemHandle = ProblemKindHandle<
  HealthCheckProblemKey,
  HealthCheckProblemEvidence
>;

let problemHandle: HealthProblemHandle | undefined;

/** Bind the registered kind (from the plugin's `init`); unset in unit tests. */
export function setHealthProblemHandle(handle: HealthProblemHandle | undefined): void {
  problemHandle = handle;
}

/** The bound kind handle, or `undefined` before `init` (and in unit tests). */
export function getHealthProblemHandle(): HealthProblemHandle | undefined {
  return problemHandle;
}

/** What one run means for its slice's problem. */
export type HealthProblemPlan = "bad" | "clear" | "clear-if-active";

/**
 * Pure. A non-healthy check status (thresholds applied) is a bad condition. A
 * healthy one clears; when the check was already healthy before this run the
 * clear is only needed if a problem is still active (self-healing after a
 * lost report), which the caller checks with an indexed lookup.
 */
export function planHealthProblemReport({
  previous,
  next,
}: {
  previous: SystemHealthStatus | undefined;
  next: HealthCheckStatus;
}): HealthProblemPlan {
  if (next !== "healthy") return "bad";
  if (previous === "degraded" || previous === "unhealthy") return "clear";
  return "clear-if-active";
}

/**
 * Pure. A bad report whose check was ALREADY failing before this run: if it
 * opens a problem (none was tracked, e.g. the check was failing before the
 * upgrade that added problems), the problem is marked backfilled and shows
 * its open time as "First seen", since the failure really started earlier.
 */
export function healthProblemAlreadyOngoing({
  previous,
  next,
}: {
  previous: SystemHealthStatus | undefined;
  next: HealthCheckStatus;
}): boolean {
  return next !== "healthy" && (previous === "degraded" || previous === "unhealthy");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneLine(text: string): string {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  return flat.length > HEALTH_PROBLEM_TEXT_MAX
    ? `${flat.slice(0, HEALTH_PROBLEM_TEXT_MAX - 1)}…`
    : flat;
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? oneLine(value) : null;
}

/**
 * Pure. One line per collector of the STORED (already secret-masked) run
 * result: its transport error and failed assertions. Raw payloads (bodies,
 * headers, rows) are never copied: the problem's audience may read the
 * system's health, not the check's full run history.
 */
export function collectorEvidence({
  result,
}: {
  result: Record<string, unknown> | undefined;
}): HealthCheckProblemCollector[] {
  const metadata = result && isRecord(result.metadata) ? result.metadata : undefined;
  const collectors = metadata && isRecord(metadata.collectors) ? metadata.collectors : {};
  const out: HealthCheckProblemCollector[] = [];
  for (const [id, entry] of Object.entries(collectors)) {
    if (!isRecord(entry) || out.length >= 50) continue;
    const outcomes = Array.isArray(entry._assertions) ? entry._assertions : [];
    // Model v2: the collector's verdict names the rules/groups that decided
    // it. Only those failures are evidence: a failing member of a passing
    // "Any of" group, or a skipped optional rule, did not make the check bad.
    const verdict = CollectorVerdictRecordSchema.safeParse(entry._verdict);
    const decidedBy = verdict.success ? new Set(verdict.data.decidedBy) : undefined;
    const failedAssertions = outcomes
      .filter((outcome): outcome is Record<string, unknown> => isRecord(outcome))
      .filter((outcome) => {
        if (!decidedBy) return outcome.passed === false;
        const state = outcome.state ?? (outcome.passed ? "pass" : "fail");
        if (state !== "fail" && state !== "error") return false;
        return (
          (typeof outcome.ruleId === "string" && decidedBy.has(outcome.ruleId)) ||
          (typeof outcome.groupId === "string" && decidedBy.has(outcome.groupId))
        );
      })
      .map((outcome) => {
        const severity = outcome.severity === "degraded" ? " (degraded)" : "";
        if (typeof outcome.message === "string" && outcome.message.length > 0) {
          return oneLine(`${outcome.message}${severity}`);
        }
        const parts = [outcome.field, outcome.jsonPath, outcome.operator, outcome.value]
          .filter((part): part is string => typeof part === "string" && part.length > 0)
          .join(" ");
        const actual = typeof outcome.actual === "string" ? `, got ${outcome.actual}` : "";
        return oneLine(`${parts}${actual}${severity}`);
      })
      .slice(0, 20);
    if (failedAssertions.length === 0 && verdict.success && verdict.data.verdict !== "healthy") {
      const summary = nonEmpty(verdict.data.summary);
      if (summary) failedAssertions.push(oneLine(summary));
    }
    const legacy = nonEmpty(entry._assertionFailed);
    if (failedAssertions.length === 0 && legacy) failedAssertions.push(legacy);
    const error = nonEmpty(collectorErrorOf(entry));
    out.push({
      id,
      collectorId: typeof entry._collectorId === "string" ? entry._collectorId : id,
      ok: error === null && failedAssertions.length === 0,
      error,
      failedAssertions,
    });
  }
  return out;
}

/** Pure. The evidence one run contributes to its slice's problem. */
export function buildHealthProblemEvidence({
  checkName,
  systemName,
  environmentName,
  status,
  runStatus,
  runAt,
  latencyMs,
  sourceLabel,
  result,
}: {
  checkName: string;
  systemName: string;
  environmentName: string | null;
  status: HealthCheckStatus;
  runStatus: HealthCheckStatus;
  runAt: Date;
  latencyMs: number | undefined;
  sourceLabel: string | undefined;
  result: Record<string, unknown> | undefined;
}): HealthCheckProblemEvidence {
  return {
    checkName,
    systemName,
    environmentName,
    status,
    runStatus,
    runAt: runAt.toISOString(),
    latencyMs: latencyMs ?? null,
    sourceLabel: sourceLabel ?? null,
    failure: runStatus === "healthy" ? null : summarizeRunFailure({ result }),
    collectors: collectorEvidence({ result }),
  };
}

/** The check's own status inside an aggregated (system, environment) view. */
export function checkStatusIn({
  state,
  configurationId,
}: {
  state: { checkStatuses: Array<{ configurationId: string; status: SystemHealthStatus }> } | undefined;
  configurationId: string;
}): SystemHealthStatus | undefined {
  return state?.checkStatuses.find((check) => check.configurationId === configurationId)?.status;
}

/**
 * Report one run's slice condition. Best-effort: a failure here is logged and
 * never fails the run (the next run reports again, and a healthy run clears
 * any problem left open).
 */
export async function reportHealthCheckProblem({
  db,
  logger,
  handle = problemHandle,
  key,
  previousCheckStatus,
  checkStatus,
  checkName,
  systemName,
  environmentName,
  runStatus,
  runAt,
  latencyMs,
  sourceLabel,
  result,
  collectorRegistry,
  strategyRegistry,
  runId,
}: {
  db: SafeDatabase<typeof schema>;
  logger: Logger;
  handle?: HealthProblemHandle;
  key: HealthCheckProblemKey;
  previousCheckStatus: SystemHealthStatus | undefined;
  /** The check's evaluated status in this slice after the run. */
  checkStatus: SystemHealthStatus | undefined;
  checkName: string;
  systemName: string;
  environmentName: string | null;
  runStatus: HealthCheckStatus;
  runAt: Date;
  latencyMs?: number;
  sourceLabel?: string;
  result?: Record<string, unknown>;
  /** Names the check's items for the story (`describeInstance`); without it every item reads "Unknown check item". */
  collectorRegistry?: Pick<CollectorRegistry, "getCollector">;
  /** Reads the check's strategy for its story links (`storyLinks`); without it none are added. */
  strategyRegistry?: Pick<HealthCheckRegistry, "getStrategy">;
  /** The stored run this report is about, when it stored one (links "Open this run"). */
  runId?: string;
}): Promise<void> {
  if (!handle || checkStatus === undefined || checkStatus === "unknown") return;
  try {
    const plan = planHealthProblemReport({ previous: previousCheckStatus, next: checkStatus });
    if (plan === "clear-if-active" && !(await handle.findActive(key))) return;

    const [assignment] = await db
      .select({
        intervalSeconds: healthCheckConfigurations.intervalSeconds,
        recoverySeconds: systemHealthChecks.recoverySeconds,
        collectors: healthCheckConfigurations.collectors,
        strategyId: healthCheckConfigurations.strategyId,
        strategyConfig: healthCheckConfigurations.config,
      })
      .from(systemHealthChecks)
      .innerJoin(
        healthCheckConfigurations,
        eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
      )
      .where(
        and(
          eq(systemHealthChecks.systemId, key.systemId),
          eq(systemHealthChecks.configurationId, key.configurationId),
        ),
      );

    const evidence = buildHealthProblemEvidence({
      checkName,
      systemName,
      environmentName,
      status: checkStatus,
      runStatus,
      runAt,
      latencyMs,
      sourceLabel,
      result,
    });
    const report = {
      key,
      severity:
        checkStatus === "healthy" ? "info" : healthProblemSeverity({ status: checkStatus }),
      title: `${checkName} failing on ${environmentName ? `${systemName} (${environmentName})` : systemName}`,
      ...(evidence.failure ? { summary: evidence.failure } : {}),
      evidence,
      observedAt: runAt,
      ...(healthProblemAlreadyOngoing({ previous: previousCheckStatus, next: checkStatus })
        ? { alreadyOngoing: true }
        : {}),
      ...(assignment
        ? {
            recoveryMs: healthCheckRecoveryMs({
              recoverySeconds: assignment.recoverySeconds,
              intervalSeconds: assignment.intervalSeconds,
            }),
          }
        : {}),
    } as const;
    const target =
      plan === "bad" && assignment
        ? await checkTarget({
            strategyId: assignment.strategyId,
            config: assignment.strategyConfig,
            strategyRegistry,
          })
        : undefined;
    // A clear keeps the story of the last bad report; the platform freezes it at close.
    await handle.report(
      plan === "bad"
        ? {
            ...report,
            condition: "bad",
            story: buildHealthProblemStory({
              checkName,
              configurationId: key.configurationId,
              systemId: key.systemId,
              ...(runId ? { runId } : {}),
              run: result,
              ...(target ? { target } : {}),
              collectors: collectorRegistry
                ? await envelopeCollectorsFor({
                    entries: assignment?.collectors ?? [],
                    result,
                    collectorRegistry,
                  })
                : [],
              contributedLinks:
                assignment && collectorRegistry
                  ? collectContributedLinks({
                      strategy: strategyRegistry?.getStrategy(assignment.strategyId),
                      strategyConfig: assignment.strategyConfig,
                      entries: assignment.collectors ?? [],
                      collectorRegistry,
                    })
                  : [],
            }),
          }
        : { ...report, condition: "clear" },
    );
  } catch (error) {
    logger.warn(
      `Failed to report the problem of check ${key.configurationId} on ${key.systemId}` +
        (key.environmentId ? ` (${key.environmentId})` : ""),
      error,
    );
  }
}

/**
 * Delete the problems of a removed assignment or configuration: no run will
 * ever clear them again, so they would stay open forever. Best-effort; a
 * failure is logged.
 */
export async function deleteHealthCheckProblems({
  match,
  logger,
  handle = problemHandle,
}: {
  match: Partial<HealthCheckProblemKey>;
  logger?: Logger;
  handle?: HealthProblemHandle;
}): Promise<void> {
  if (!handle) return;
  try {
    await handle.deleteForSubject(match);
  } catch (error) {
    logger?.warn("Failed to delete health-check problems", error);
  }
}
