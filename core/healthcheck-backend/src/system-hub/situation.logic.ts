import { resolveRoute, STATUS_WORD, worstStatus, type StatusKind } from "@checkstack/common";
import type {
  SystemActivityItem,
  SystemFailingItem,
} from "@checkstack/catalog-common";
import type { SystemSituationPart } from "@checkstack/catalog-backend-api";
import {
  healthcheckRoutes,
  healthStatusToKind,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import { describeConfigChange } from "../config-change-log";
import type { ConfigChangeRow } from "../config-change-log";
import { HEALTHCHECK_HUB_SOURCE_ID } from "./source-id";

type RunStatus = "healthy" | "degraded" | "unhealthy";

/** The slice of `getSystemHealthOverview` the hub reads (structural). */
export interface OverviewCheck {
  configurationId: string;
  configurationName: string;
  enabled: boolean;
  paused: boolean;
  status: RunStatus;
  environmentIds?: string[] | null;
  lastSuccessfulRunAt?: Date;
  recentRuns: Array<{ status: RunStatus; timestamp: Date }>;
  perEnvironment: Array<{
    environmentId: string | null;
    sourceId: string | null;
    sourceLabel?: string;
    sourceOrphaned?: boolean;
    status: RunStatus;
  }>;
}

/** Latest rollup transition per environment (null = env-less). */
export interface LatestTransition {
  environmentId: string | null;
  toStatus: RunStatus;
  at: Date;
}

/** Newest non-healthy run per failing configuration. */
export interface FailingRun {
  configurationId: string;
  /** Why it failed, in one line (`summarizeRunFailure`). */
  reason: string | null;
  timestamp: Date;
}

function toKind(status: SystemHealthStatus): StatusKind {
  return healthStatusToKind({ status });
}

/** Slices that count for the check (not orphaned, inside the env filter). */
function effectiveSlices({
  check,
  environmentId,
}: {
  check: OverviewCheck;
  environmentId: string | null;
}): OverviewCheck["perEnvironment"] {
  const selector = check.environmentIds;
  return check.perEnvironment.filter((slice) => {
    if (slice.sourceOrphaned) return false;
    if (
      slice.environmentId !== null &&
      selector &&
      selector.length > 0 &&
      !selector.includes(slice.environmentId)
    ) {
      return false;
    }
    return environmentId === null || slice.environmentId === environmentId;
  });
}

/**
 * When a failing check started failing, from its recent run window: the first
 * run of the trailing non-healthy streak; when the whole window fails, just
 * after the last success (or unknown).
 */
export function failingSince({ check }: { check: OverviewCheck }): Date | null {
  const runs = check.recentRuns;
  let index = runs.length;
  while (index > 0 && runs[index - 1]?.status !== "healthy") index -= 1;
  if (index === runs.length) return null;
  if (index > 0) return runs[index]?.timestamp ?? null;
  return check.lastSuccessfulRunAt ?? runs[0]?.timestamp ?? null;
}

function checkHref({
  systemId,
  configurationId,
}: {
  systemId: string;
  configurationId: string;
}): string {
  return resolveRoute(healthcheckRoutes.routes.historyDetail, {
    systemId,
    configId: configurationId,
  });
}

/**
 * Pure: the health-check slice of a system's situation. Paused or disabled
 * checks never fail; a system whose checks are all paused reports `paused`; a
 * system with no checks reports no status (the hub shows `nodata`).
 */
export function buildHealthcheckSituation({
  systemId,
  environmentId,
  checks,
  visibleIds,
  transitions,
  failingRuns,
}: {
  systemId: string;
  environmentId: string | null;
  checks: OverviewCheck[];
  /** The checks the caller may see: the others count for the status, unnamed. */
  visibleIds: ReadonlySet<string>;
  transitions: LatestTransition[];
  failingRuns: FailingRun[];
}): SystemSituationPart {
  const assigned = checks.filter((check) => check.enabled);
  if (assigned.length === 0) return {};
  const active = assigned.filter((check) => !check.paused);
  if (active.length === 0) {
    return {
      status: {
        status: "paused",
        since: null,
        sinceEnvironmentId: null,
        environments: [],
      },
      failing: [],
    };
  }

  const runByConfig = new Map(
    failingRuns.map((run) => [run.configurationId, run]),
  );
  const envStatuses = new Map<string, StatusKind[]>();
  const failing: SystemFailingItem[] = [];
  const checkKinds: StatusKind[] = [];

  for (const check of active) {
    const slices = effectiveSlices({ check, environmentId });
    if (environmentId !== null && slices.length === 0) continue;
    const kind =
      environmentId === null
        ? toKind(check.status)
        : (worstStatus({ statuses: slices.map((s) => toKind(s.status)) }) ??
          "nodata");
    checkKinds.push(kind);
    for (const slice of slices) {
      if (slice.environmentId === null) continue;
      const list = envStatuses.get(slice.environmentId) ?? [];
      list.push(toKind(slice.status));
      envStatuses.set(slice.environmentId, list);
    }
    if (kind !== "down" && kind !== "degraded") continue;
    if (!visibleIds.has(check.configurationId)) continue;

    const failingSlices = slices.filter((slice) => slice.status !== "healthy");
    const labels = [
      ...new Set(failingSlices.map((slice) => slice.sourceLabel ?? "Local")),
    ];
    const run = runByConfig.get(check.configurationId);
    failing.push({
      sourceId: HEALTHCHECK_HUB_SOURCE_ID,
      kind: "check",
      id: check.configurationId,
      name: check.configurationName,
      status: kind,
      since: failingSince({ check }),
      locations:
        slices.length > 0
          ? { failing: failingSlices.length, total: slices.length, labels }
          : null,
      lastResult: run?.reason ?? null,
      lastResultAt: run?.timestamp ?? null,
      href: checkHref({ systemId, configurationId: check.configurationId }),
    });
  }

  const status = worstStatus({ statuses: checkKinds }) ?? "nodata";
  const relevantTransitions = transitions.filter(
    (transition) =>
      (environmentId === null || transition.environmentId === environmentId) &&
      toKind(transition.toStatus) === status,
  );
  const sinceTransition = relevantTransitions.toSorted(
    (a, b) => a.at.getTime() - b.at.getTime(),
  )[0];

  return {
    status: {
      status,
      since: sinceTransition?.at ?? null,
      sinceEnvironmentId: sinceTransition?.environmentId ?? null,
      environments: [...envStatuses.entries()].map(([id, kinds]) => ({
        environmentId: id,
        status: worstStatus({ statuses: kinds }) ?? "nodata",
      })),
    },
    failing,
  };
}

/** The state word the pages show ("Up", "Down"), inside a sentence. */
function statusWord(status: RunStatus): string {
  return STATUS_WORD[toKind(status)].toLowerCase();
}

export interface TransitionRow {
  id: string;
  configurationId: string;
  configurationName: string;
  environmentId: string | null;
  fromStatus: RunStatus | null;
  toStatus: RunStatus;
  transitionedAt: Date;
}

/**
 * Pure: status transitions and configuration changes as hub activity, newest
 * first, capped at `limit`.
 */
export function buildHealthcheckActivity({
  systemId,
  transitions,
  changes,
  deletedConfigurationIds,
  showDeletedNames,
  limit,
}: {
  systemId: string;
  transitions: TransitionRow[];
  changes: ConfigChangeRow[];
  /** Configurations that no longer exist: their changes get no link. */
  deletedConfigurationIds: Set<string>;
  /**
   * Nothing says any more whether a deleted check was private to a team, so
   * its name is only for a caller that may see every check.
   */
  showDeletedNames: boolean;
  limit: number;
}): SystemActivityItem[] {
  const statusItems: SystemActivityItem[] = transitions.map((row) => ({
    id: `${HEALTHCHECK_HUB_SOURCE_ID}:transition:${row.id}`,
    sourceId: HEALTHCHECK_HUB_SOURCE_ID,
    kind: "status",
    at: row.transitionedAt,
    title: row.fromStatus
      ? `${row.configurationName} went from ${statusWord(row.fromStatus)} to ${statusWord(row.toStatus)}`
      : `${row.configurationName} is ${statusWord(row.toStatus)}`,
    status: toKind(row.toStatus),
    actor: null,
    href: checkHref({ systemId, configurationId: row.configurationId }),
  }));
  const changeItems: SystemActivityItem[] = changes.map((row) => ({
    id: `${HEALTHCHECK_HUB_SOURCE_ID}:change:${row.id}`,
    sourceId: HEALTHCHECK_HUB_SOURCE_ID,
    kind: "config-change",
    at: row.createdAt,
    title: describeConfigChange({
      action: row.action,
      configurationName:
        deletedConfigurationIds.has(row.configurationId) && !showDeletedNames
          ? "a check that no longer exists"
          : row.configurationName,
      changes: row.changes,
    }),
    status: null,
    actor: row.actor,
    href:
      row.action === "deleted" ||
      deletedConfigurationIds.has(row.configurationId)
        ? null
        : resolveRoute(healthcheckRoutes.routes.edit, {
            configId: row.configurationId,
          }),
  }));
  return [...statusItems, ...changeItems]
    .toSorted((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);
}
