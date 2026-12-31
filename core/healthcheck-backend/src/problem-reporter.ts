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
  explainRun,
  storedCollectorEntries,
  storedRuleText,
  type EnvelopeCollectorInfo,
  type HealthCheckProblemCollector,
  type HealthCheckProblemEvidence,
  type HealthCheckProblemKey,
  type HealthCheckStatus,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import * as schema from "./schema";
import { healthCheckConfigurations, systemHealthChecks } from "./schema";
import { anySourceMayRunSlice, type AssignmentSelection } from "./effective-environments";
import { summarizeRunFailure } from "./run-failure-summary";
import { checkTarget, envelopeCollectorsFor } from "./run-explanation";
import { buildHealthProblemStory, collectContributedLinks } from "./problem-story";
import {
  correctHealthProblemWording,
  fillProblemNames,
  healthProblemTitle,
  type HealthProblemNames,
} from "./problem-names";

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
 * result: its transport error and the rules that count against the run, in the
 * words of the run page. Raw payloads (bodies, headers, rows) are never
 * copied: the problem's audience may read the system's health, not the check's
 * full run history.
 */
export function collectorEvidence({
  result,
  collectors = [],
}: {
  result: Record<string, unknown> | undefined;
  collectors?: ReadonlyArray<EnvelopeCollectorInfo>;
}): HealthCheckProblemCollector[] {
  const { rules } = explainRun({ run: result, collectors });
  return storedCollectorEntries(result)
    .slice(0, 50)
    .map(([id, entry]) => {
      const degraded = new Set(
        (Array.isArray(entry._assertions) ? entry._assertions : []).flatMap((outcome, index) =>
          isRecord(outcome) && outcome.severity === "degraded"
            ? [typeof outcome.ruleId === "string" ? outcome.ruleId : `${id}#${index}`]
            : [],
        ),
      );
      const failedAssertions = rules
        .filter((rule) => rule.failing && rule.itemId === id)
        .slice(0, 20)
        .map((rule) => {
          // The row names the item; a line only adds the part of it.
          const text =
            rule.where === rule.itemLabel ? rule.text.slice(`${rule.where}: `.length) : rule.text;
          return oneLine(
            `${text.charAt(0).toUpperCase()}${text.slice(1)}${degraded.has(rule.ruleId) ? " (degraded)" : ""}`,
          );
        });
      const verdict = CollectorVerdictRecordSchema.safeParse(entry._verdict);
      if (failedAssertions.length === 0 && verdict.success && verdict.data.verdict !== "healthy") {
        const summary = nonEmpty(verdict.data.summary);
        if (summary) failedAssertions.push(storedRuleText({ text: summary }));
      }
      const saved = nonEmpty(entry._assertionFailed);
      if (failedAssertions.length === 0 && saved) failedAssertions.push(storedRuleText({ text: saved }));
      const error = nonEmpty(collectorErrorOf(entry));
      return {
        id,
        collectorId: typeof entry._collectorId === "string" ? entry._collectorId : id,
        ok: error === null && failedAssertions.length === 0,
        error,
        failedAssertions,
      };
    });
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
  collectors = [],
  target,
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
  /** The check's items by name, with their result contracts (`envelopeCollectorsFor`). */
  collectors?: ReadonlyArray<EnvelopeCollectorInfo>;
  /** Where the check connects to: "orders-db:5432". */
  target?: string;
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
    failure: runStatus === "healthy" ? null : summarizeRunFailure({ result, collectors, ...(target ? { target } : {}) }),
    collectors: collectorEvidence({ result, collectors }),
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

/** Whether some location still runs the check for this slice, going by its settings. */
function mayReportTrouble({
  assignment: { enabled, paused, ...selection },
  key: { environmentId },
}: {
  assignment: AssignmentSelection & { enabled: boolean; paused: boolean };
  key: HealthCheckProblemKey;
}): boolean {
  return enabled && !paused && anySourceMayRunSlice({ ...selection, environmentId });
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
  checkName: knownCheckName,
  systemName: knownSystemName,
  environmentName: knownEnvironmentName,
  runStatus,
  runAt,
  latencyMs,
  sourceLabel,
  result,
  collectorRegistry,
  strategyRegistry,
  runId,
  onError,
}: {
  db: SafeDatabase<typeof schema>;
  logger: Logger;
  handle?: HealthProblemHandle;
  key: HealthCheckProblemKey;
  previousCheckStatus: SystemHealthStatus | undefined;
  /** The check's evaluated status in this slice after the run. */
  checkStatus: SystemHealthStatus | undefined;
  /** Left out when the caller could not resolve it; never pass an id. */
  checkName?: string;
  systemName?: string;
  environmentName?: string;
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
  /** Told about a report that failed, for a caller that can try again. */
  onError?: (error: unknown) => void;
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
      .where(
        and(
          eq(systemHealthChecks.systemId, key.systemId),
          eq(systemHealthChecks.configurationId, key.configurationId),
        ),
      );

    // A run that was already on its way (or a late satellite result) when the
    // check was paused, turned off or moved must not open a problem again: no
    // later run would clear it.
    if (plan === "bad" && assignment && !mayReportTrouble({ assignment, key })) return;

    const target =
      plan === "bad" && assignment
        ? await checkTarget({
            strategyId: assignment.strategyId,
            config: assignment.strategyConfig,
            strategyRegistry,
          })
        : undefined;
    const collectors =
      (plan === "bad" || runStatus !== "healthy") && collectorRegistry
        ? await envelopeCollectorsFor({ entries: assignment?.collectors ?? [], result, collectorRegistry })
        : [];
    const known: HealthProblemNames = {
      ...(knownCheckName === undefined ? {} : { checkName: knownCheckName }),
      ...(knownSystemName === undefined ? {} : { systemName: knownSystemName }),
      ...(knownEnvironmentName === undefined ? {} : { environmentName: knownEnvironmentName }),
    };
    const missingName =
      knownCheckName === undefined ||
      knownSystemName === undefined ||
      (key.environmentId !== null && knownEnvironmentName === undefined);
    const names = fillProblemNames({
      key,
      known,
      // A name never costs the report: without the open problem's evidence
      // the neutral words are used.
      lastKnown: missingName
        ? await handle.findActiveEvidence(key).catch((error: unknown) => {
            logger.warn("Could not read the open problem's names", error);
            return null;
          })
        : null,
    });
    const { checkName } = names;
    // What the open problem could not name before is put right first, so that
    // the report below finds its names.
    await handle
      .correctWording({ key, correct: (stored) => correctHealthProblemWording({ stored, known }) })
      .catch((error: unknown) => logger.warn("Could not correct the open problem's names", error));
    const evidence = buildHealthProblemEvidence({
      ...names,
      status: checkStatus,
      runStatus,
      runAt,
      latencyMs,
      sourceLabel,
      result,
      collectors,
      ...(target ? { target } : {}),
    });
    const report = {
      key,
      severity:
        checkStatus === "healthy" ? "info" : healthProblemSeverity({ status: checkStatus }),
      title: healthProblemTitle(names),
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
              collectors,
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
    onError?.(error);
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
