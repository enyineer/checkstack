import type { SystemHealthStatus } from "@checkstack/healthcheck-common";
import { healthStatusToKind } from "@checkstack/healthcheck-common";
import { countLabel, STATUS_RANK, type StatusKind } from "@checkstack/common";

/**
 * Pure helpers for the Health checks index (Monitors > Health checks): the
 * Checks / Runs tabs and the per-check status rollup the Checks
 * table and the Monitors landing count read.
 */

/**
 * The index tabs. The former `configure` tab (platform notification defaults)
 * moved to Settings > Platform > Health check settings; the page redirects
 * `?tab=configure` there (`healthChecksIndexLegacyTarget`).
 */
export const HEALTH_CHECK_TABS = ["checks", "runs"] as const;
export type HealthCheckTab = (typeof HEALTH_CHECK_TABS)[number];

/**
 * The tab from `?tab=`, falling back to `fallback` (the Runs route opens on
 * Runs). A tab the caller may not see falls back to Checks.
 */
export function healthCheckTabFromSearch({
  searchParams,
  fallback,
  visible,
}: {
  searchParams: URLSearchParams;
  fallback: HealthCheckTab;
  visible: ReadonlySet<HealthCheckTab>;
}): HealthCheckTab {
  const raw = searchParams.get("tab");
  const tab = HEALTH_CHECK_TABS.find((candidate) => candidate === raw) ?? fallback;
  return visible.has(tab) ? tab : "checks";
}

/** One check's slice of the bulk matrix (the fields this page reads). */
interface CheckStatusEntry {
  configurationId: string;
  status: SystemHealthStatus;
  lastRunAt?: Date;
}

/** The bulk matrix shape (`getBulkSystemHealthMatrix.statuses`). */
export type HealthMatrix = Record<
  string,
  {
    /** The system's overall status (an active incident can force it Down). */
    status?: SystemHealthStatus;
    checkStatuses: CheckStatusEntry[];
    environments: Record<string, { checkStatuses: CheckStatusEntry[] }>;
  }
>;

/** A check's rollup across the systems it runs on. */
export interface CheckRollup {
  /** Worst status over every system the check runs on. */
  kind: StatusKind;
  /** The systems that report this check, the worst one first. */
  systemIds: string[];
  /** Most recent run across those systems. */
  lastRunAt?: Date;
}

/**
 * Roll the per-system matrix up per check: the worst status across every
 * system it runs on, in the selected environment when one is chosen
 * (otherwise the cross-environment rollup).
 */
export function rollupByCheck({
  matrix,
  environmentId,
}: {
  matrix: HealthMatrix;
  environmentId: string | undefined;
}): Map<string, CheckRollup> {
  const byCheck = new Map<string, CheckRollup>();
  for (const [systemId, system] of Object.entries(matrix)) {
    const entries = environmentId
      ? (system.environments[environmentId]?.checkStatuses ?? [])
      : system.checkStatuses;
    for (const entry of entries) {
      const kind = healthStatusToKind({ status: entry.status });
      const previous = byCheck.get(entry.configurationId);
      if (!previous) {
        byCheck.set(entry.configurationId, {
          kind,
          systemIds: [systemId],
          lastRunAt: entry.lastRunAt,
        });
        continue;
      }
      const worse = STATUS_RANK[kind] > STATUS_RANK[previous.kind];
      byCheck.set(entry.configurationId, {
        kind: worse ? kind : previous.kind,
        systemIds: worse ? [systemId, ...previous.systemIds] : [...previous.systemIds, systemId],
        lastRunAt: latest({ a: previous.lastRunAt, b: entry.lastRunAt }),
      });
    }
  }
  return byCheck;
}

function latest({ a, b }: { a?: Date; b?: Date }): Date | undefined {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/** One read asks for this many checks at most (`latestFailureOf`). */
const MAX_FAILURES = 100;

/** The failing checks whose reason the list shows, each on its worst system; paused ones left out. */
export function failuresToExplain({
  rollups,
  pausedIds,
}: {
  rollups: ReadonlyMap<string, CheckRollup>;
  pausedIds: ReadonlySet<string>;
}): Array<{ configurationId: string; systemId: string }> {
  return [...rollups]
    .filter(([id, { kind }]) => (kind === "down" || kind === "degraded") && !pausedIds.has(id))
    .toSorted(([, a], [, b]) => STATUS_RANK[b.kind] - STATUS_RANK[a.kind])
    .slice(0, MAX_FAILURES)
    .flatMap(([configurationId, { systemIds }]) =>
      systemIds[0] ? [{ configurationId, systemId: systemIds[0] }] : [],
    );
}

/** The Systems cell: the name of the only system, else how many. */
export function systemsCell({
  systemIds,
  systemNames,
}: {
  systemIds: readonly string[];
  systemNames: ReadonlyMap<string, string>;
}): { text: string; systemId?: string } {
  const [only] = systemIds;
  if (only === undefined) return { text: "None" };
  const name = systemIds.length === 1 ? systemNames.get(only) : undefined;
  return name
    ? { text: name, systemId: only }
    : { text: countLabel({ count: systemIds.length, singular: "system" }) };
}

/**
 * A row's displayed status: a paused check shows Paused whatever its last
 * runs said; a check with no runs anywhere shows No data.
 */
export function checkRowKind({
  paused,
  rollup,
}: {
  paused: boolean;
  rollup: CheckRollup | undefined;
}): StatusKind {
  if (paused) return "paused";
  return rollup?.kind ?? "nodata";
}

/**
 * How many checks are failing (Down on at least one system) - the Monitors
 * landing count. Paused checks are left out.
 */
export function countFailingChecks({
  rollups,
  pausedIds,
}: {
  rollups: ReadonlyMap<string, CheckRollup>;
  pausedIds?: ReadonlySet<string>;
}): number {
  let failing = 0;
  for (const [configurationId, rollup] of rollups) {
    if (pausedIds?.has(configurationId)) continue;
    if (rollup.kind === "down") failing += 1;
  }
  return failing;
}

/** How many checks are Degraded (and not Down) on at least one system. Paused checks are left out. */
export function countDegradedChecks({
  rollups,
  pausedIds,
}: {
  rollups: ReadonlyMap<string, CheckRollup>;
  pausedIds?: ReadonlySet<string>;
}): number {
  let degraded = 0;
  for (const [configurationId, rollup] of rollups) {
    if (pausedIds?.has(configurationId)) continue;
    if (rollup.kind === "degraded") degraded += 1;
  }
  return degraded;
}

/** What is failing, from the one bulk matrix: the Monitors landing and the index agree. */
export interface FailingSummary {
  /** Checks that are Down on at least one system (paused ones left out). */
  failingChecks: number;
  /**
   * Systems that are Down although none of their checks is (an active incident
   * forces the whole system Down), so they never show up as a failing check.
   */
  systemsDownWithoutCheck: number;
}

/**
 * The single source of "what is failing" for the Health checks index and the
 * Monitors landing card. Both used to count per-check rollups only (and the
 * landing forgot the paused checks), so a system the platform showed as Down
 * read "No checks failing" on Monitors.
 */
export function summarizeFailing({
  matrix,
  environmentId,
  pausedIds,
}: {
  matrix: HealthMatrix;
  environmentId: string | undefined;
  pausedIds?: ReadonlySet<string>;
}): FailingSummary {
  const rollups = rollupByCheck({ matrix, environmentId });
  let systemsDownWithoutCheck = 0;
  for (const system of Object.values(matrix)) {
    if (system.status !== "unhealthy") continue;
    const entries = environmentId
      ? (system.environments[environmentId]?.checkStatuses ?? [])
      : system.checkStatuses;
    const hasFailingCheck = entries.some(
      (entry) =>
        entry.status === "unhealthy" && !pausedIds?.has(entry.configurationId),
    );
    if (!hasFailingCheck) systemsDownWithoutCheck += 1;
  }
  return {
    failingChecks: countFailingChecks({ rollups, pausedIds }),
    systemsDownWithoutCheck,
  };
}

/** The sentence for a failing summary, or undefined when nothing fails. */
export function failingSummaryText({
  summary,
}: {
  summary: FailingSummary;
}): string | undefined {
  const parts: string[] = [];
  if (summary.failingChecks > 0) {
    parts.push(
      `${summary.failingChecks} ${summary.failingChecks === 1 ? "check" : "checks"} failing`,
    );
  }
  if (summary.systemsDownWithoutCheck > 0) {
    parts.push(
      `${summary.systemsDownWithoutCheck} ${summary.systemsDownWithoutCheck === 1 ? "system" : "systems"} down`,
    );
  }
  return parts.length === 0 ? undefined : parts.join(", ");
}

/**
 * The line on the Monitors landing card. Nothing configured is NEVER the
 * all-clear phrase: with no health checks the card says so instead of
 * "No checks failing".
 */
export function landingStatLine({
  failingText,
  degradedCount = 0,
  checkCount,
  scopeOfRead,
}: {
  failingText: string | undefined;
  /** Checks that are Degraded (not Down) on at least one system. */
  degradedCount?: number;
  checkCount: number | undefined;
  scopeOfRead: "visible" | "all";
}): { text: string; tone: "down" | "degraded" | "neutral" } {
  const degradedText = degradedCount > 0 ? `${degradedCount} degraded` : undefined;
  if (failingText !== undefined) {
    return { text: [failingText, degradedText].filter(Boolean).join(", "), tone: "down" };
  }
  if (degradedText !== undefined) return { text: degradedText, tone: "degraded" };
  if (checkCount === 0) return { text: "Not set up yet", tone: "neutral" };
  return {
    text:
      scopeOfRead === "visible"
        ? "None of the checks you can see failing"
        : "No checks failing",
    tone: "neutral",
  };
}
