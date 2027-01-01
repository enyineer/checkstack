import {
  extractErrorMessage,
  qualifyId,
  resolveText,
  STATUS_RANK,
  worstStatus,
  unknownName,
} from "@checkstack/common";
import {
  resolveEnvironmentStatus,
  resolveSystemStatus,
} from "@checkstack/triage-common";

/** The contributor whose status slice is the measured check health. */
const HEALTH_SOURCE_ID = "healthcheck";
import type {
  SystemActivityItem,
  SystemActivityPage,
  SystemDisplayStatus,
  SystemDownstreamItem,
  SystemHubCoverage,
  SystemSituation,
  SystemStatusPageComponent,
} from "@checkstack/catalog-common";
import type {
  SystemHubResult,
  SystemHubStatusPart,
  SystemSituationPart,
} from "@checkstack/catalog-backend-api";

/**
 * Pure merge rules of the system hub reads (pinned by `merge.logic.test.ts`).
 * Every source is read independently; one source failing or being unreadable
 * never fails the whole read, it only shows up in `coverage`.
 */

/** How one source answered. */
export type SourceOutcome<T> = SourceName &
  (
    | { outcome: "ok"; value: T }
    | { outcome: "inaccessible" }
    | { outcome: "failed"; error: string }
  );

/** A source's id and what it reads, in plain words. */
export interface SourceName {
  sourceId: string;
  label: string;
}

/** Default per-source time budget. */
export const SOURCE_TIMEOUT_MS = 2000;

/** Errors that mean "the caller may not read this", not "it broke". */
const ACCESS_DENIED_CODES = new Set(["FORBIDDEN", "UNAUTHORIZED"]);

function isAccessDenied(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && ACCESS_DENIED_CODES.has(code);
}

/**
 * Run one source read under a time budget. A throw or timeout becomes
 * `failed`; an access-denied error (`FORBIDDEN` / `UNAUTHORIZED`, as thrown by
 * a re-entered platform procedure) becomes `inaccessible`.
 */
export async function runSource<T>({
  sourceId,
  label,
  read,
  timeoutMs = SOURCE_TIMEOUT_MS,
}: {
  sourceId: string;
  label: string;
  read: () => Promise<SystemHubResult<T>>;
  timeoutMs?: number;
}): Promise<SourceOutcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });
  try {
    const result = await Promise.race([read(), timeout]);
    if (!result.accessible) return { sourceId, label, outcome: "inaccessible" };
    return { sourceId, label, outcome: "ok", value: result.value };
  } catch (error) {
    if (isAccessDenied(error)) return { sourceId, label, outcome: "inaccessible" };
    return { sourceId, label, outcome: "failed", error: extractErrorMessage(error) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Coverage of a set of source outcomes (each list sorted, deduped). */
export function buildCoverage(
  outcomes: ReadonlyArray<SourceOutcome<unknown>>,
): SystemHubCoverage {
  const pick = (kind: SourceOutcome<unknown>["outcome"]) =>
    [
      ...new Set(
        outcomes.filter((o) => o.outcome === kind).map((o) => o.sourceId),
      ),
    ].toSorted();
  return {
    checkedSources: pick("ok"),
    inaccessibleSources: pick("inaccessible"),
    failedSources: pick("failed"),
    sourceLabels: Object.fromEntries(
      outcomes.map((o) => [o.sourceId, o.label]),
    ),
  };
}

function rank(status: SystemDisplayStatus): number {
  return STATUS_RANK[status];
}

/** null sorts after any date (unknown "since" = least urgent tie-break). */
function compareSinceAsc(a: Date | null, b: Date | null): number {
  if (a && b) return a.getTime() - b.getTime();
  if (a) return -1;
  if (b) return 1;
  return 0;
}

function okValues<T>(outcomes: ReadonlyArray<SourceOutcome<T>>): T[] {
  const values: T[] = [];
  for (const o of outcomes) if (o.outcome === "ok") values.push(o.value);
  return values;
}

/**
 * Merge the downstream slices: dedupe by system (the shallowest depth wins),
 * sum the hidden counts, order worst status first, then nearest, then name.
 */
export function mergeDownstream(
  slices: ReadonlyArray<{ items: SystemDownstreamItem[]; hiddenCount: number }>,
): { items: SystemDownstreamItem[]; hiddenCount: number } {
  const bySystem = new Map<string, SystemDownstreamItem>();
  let hiddenCount = 0;
  for (const slice of slices) {
    hiddenCount += slice.hiddenCount;
    for (const item of slice.items) {
      const existing = bySystem.get(item.systemId);
      if (!existing || item.depth < existing.depth) {
        bySystem.set(item.systemId, item);
      }
    }
  }
  const items = [...bySystem.values()].toSorted(
    (a, b) =>
      rank(b.status) - rank(a.status) ||
      a.depth - b.depth ||
      a.name.localeCompare(b.name),
  );
  return { items, hiddenCount };
}

/** Statuses that apply to the whole system when no environment explains them. */
const SYSTEM_WIDE_STATUSES: ReadonlySet<SystemDisplayStatus> = new Set([
  "down",
  "degraded",
  "maintenance",
]);

/**
 * Make the per-environment words agree with the system's own status.
 *
 * Only health checks know environments; an incident that forces the status,
 * a breaching SLO, a maintenance window or triage report on the WHOLE system.
 * When the rolled-up `status` is worse than every environment (so no
 * environment explains it), the cause is system-wide and applies to each
 * environment: "production up" next to a Down header would contradict it.
 * A status that an environment already explains (production down, staging up)
 * leaves the environments untouched. Pure.
 */
export function foldSystemWideStatus({
  status,
  environments,
}: {
  status: SystemDisplayStatus;
  environments: ReadonlyArray<{
    environmentId: string;
    name: string;
    status: SystemDisplayStatus;
  }>;
}): Array<{ environmentId: string; name: string; status: SystemDisplayStatus }> {
  const worstEnvironment = Math.max(
    -1,
    ...environments.map((environment) => rank(environment.status)),
  );
  if (!SYSTEM_WIDE_STATUSES.has(status) || rank(status) <= worstEnvironment) {
    return [...environments];
  }
  return environments.map((environment) =>
    rank(environment.status) < rank(status)
      ? { ...environment, status }
      : environment,
  );
}

/**
 * Merge every source's situation slice into the hub's situation.
 *
 * - status: worst wins (`worstStatus` rank: down > degraded > nodata >
 *   maintenance > paused > up); no status slice at all = `nodata`.
 * - since / sinceEnvironmentId: from the slice that set the worst status (the
 *   earliest known `since` among equally-worst slices).
 * - environments: worst per environment, named from `environmentNames`
 *   (unknown ids keep the id as name), ordered by name; a system-wide status
 *   no environment explains is folded in (see `foldSystemWideStatus`).
 * - failing: worst first, then longest failing (oldest `since`), then name.
 * - incidents: status-forcing first, then most recently updated.
 * - maintenances: soonest start first.
 */
export function mergeSituation({
  systemId,
  evaluatedAt,
  parts,
  environmentNames,
  statusPages,
  reachSourceIds,
}: {
  systemId: string;
  evaluatedAt: Date;
  parts: ReadonlyArray<SourceOutcome<SystemSituationPart>>;
  environmentNames: ReadonlyMap<string, string>;
  /** Platform status-page source (read by catalog-backend itself). */
  statusPages?: SourceOutcome<SystemStatusPageComponent[]>;
  /** The sources that feed `reach` (see `SystemHubContributor.feedsReach`). */
  reachSourceIds: ReadonlySet<string>;
}): SystemSituation {
  const values = okValues(parts);

  const statusSlices = values.flatMap((v) => (v.status ? [v.status] : []));
  const status: SystemDisplayStatus =
    worstStatus({ statuses: statusSlices.map((s) => s.status) }) ?? "nodata";
  const setters = statusSlices
    .filter((s) => s.status === status)
    .toSorted((a, b) => compareSinceAsc(a.since, b.since));
  const setter = setters[0];

  const envStatuses = new Map<string, SystemDisplayStatus[]>();
  for (const slice of statusSlices) {
    for (const env of slice.environments) {
      const list = envStatuses.get(env.environmentId) ?? [];
      list.push(env.status);
      envStatuses.set(env.environmentId, list);
    }
  }
  const environments = foldSystemWideStatus({
    status,
    environments: [...envStatuses.entries()]
      .map(([environmentId, statuses]) => ({
        environmentId,
        name: environmentNames.get(environmentId) ?? unknownName({ thing: "environment" }),
        status: worstStatus({ statuses }) ?? ("nodata" as SystemDisplayStatus),
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  });

  const failing = values
    .flatMap((v) => v.failing ?? [])
    .toSorted(
      (a, b) =>
        rank(b.status) - rank(a.status) ||
        compareSinceAsc(a.since, b.since) ||
        a.name.localeCompare(b.name),
    );

  const incidents = values
    .flatMap((v) => v.incidents ?? [])
    .toSorted(
      (a, b) =>
        Number(b.forcesStatus) - Number(a.forcesStatus) ||
        (b.lastUpdateAt?.getTime() ?? 0) - (a.lastUpdateAt?.getTime() ?? 0),
    );

  const maintenances = values
    .flatMap((v) => v.maintenances ?? [])
    .toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  const sections = parts.flatMap((part) =>
    part.outcome === "ok"
      ? (part.value.sections ?? []).map((section) => ({
          id: qualifyId({ pluginId: part.sourceId.split(".")[0] ?? part.sourceId, localId: section.id }),
          sourceId: part.sourceId,
          title: resolveText(section.title),
          items: section.items,
          ...(section.hiddenCount === undefined
            ? {}
            : { hiddenCount: section.hiddenCount }),
        }))
      : [],
  );

  const downstream = mergeDownstream(
    values.flatMap((v) => (v.downstream ? [v.downstream] : [])),
  );

  // One entry per (page, label): a page that shows the system in several
  // widgets (a status list, an uptime bar, ...) is one place readers see it,
  // not one per widget ("Test on Test" five times, "5 components").
  const statusPageComponents =
    statusPages?.outcome === "ok"
      ? [
          ...new Map(
            statusPages.value.map((component) => [
              `${component.statusPageId}\u0000${component.label}`,
              component,
            ]),
          ).values(),
        ].toSorted(
          (a, b) =>
            a.statusPageName.localeCompare(b.statusPageName) ||
            a.label.localeCompare(b.label),
        )
      : [];

  const coverage = buildCoverage(
    statusPages ? [...parts, statusPages] : parts,
  );

  return {
    systemId,
    evaluatedAt,
    status,
    since: setter?.since ?? null,
    sinceEnvironmentId: setter?.sinceEnvironmentId ?? null,
    environments,
    failing,
    response: { incidents, maintenances },
    reach: {
      downstream: downstream.items,
      hiddenDownstreamCount: downstream.hiddenCount,
      statusPageComponents,
      failedSources: coverage.failedSources.filter((id) =>
        reachSourceIds.has(id),
      ),
    },
    sections,
    coverage,
  };
}

/**
 * Merge every source's activity entries: drop entries not strictly older than
 * `before`, dedupe by id, newest first (id breaks ties so paging is stable),
 * capped at `limit`.
 */
export function mergeActivity({
  outcomes,
  limit,
  before,
}: {
  outcomes: ReadonlyArray<SourceOutcome<SystemActivityItem[]>>;
  limit: number;
  before: Date;
}): SystemActivityPage {
  const seen = new Set<string>();
  const items: SystemActivityItem[] = [];
  for (const item of okValues(outcomes).flat()) {
    if (item.at.getTime() >= before.getTime()) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return {
    items: items
      .toSorted(
        (a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id),
      )
      .slice(0, limit),
    coverage: buildCoverage(outcomes),
  };
}

/**
 * Apply a dedicated status source (triage, PLAN D10) over the contributors.
 *
 * - Source not ok (denied, failed, timed out) or no opinion (`null`): the
 *   contributors stand unchanged and the source is NOT added to the coverage
 *   (it is an optional enhancer, not a source the caller must see).
 * - Otherwise the source owns the banner, combined with the measured check
 *   health by `resolveSystemStatus` (worst wins, like the Systems list):
 *   contributor status slices are dropped, but their per-environment statuses are kept (triage groups do
 *   not carry them) and `since` falls back to the earliest contributor slice
 *   that reports the same status.
 */
export function applyStatusSource({
  contributed,
  statusOutcome,
}: {
  contributed: ReadonlyArray<SourceOutcome<SystemSituationPart>>;
  statusOutcome: SourceOutcome<SystemHubStatusPart | null> | undefined;
}): SourceOutcome<SystemSituationPart>[] {
  if (
    !statusOutcome ||
    statusOutcome.outcome !== "ok" ||
    statusOutcome.value === null
  ) {
    return [...contributed];
  }
  const owner = statusOutcome.value;
  const slices = okValues(contributed).flatMap((v) => (v.status ? [v.status] : []));

  const byEnvironment = new Map<string, SystemDisplayStatus[]>();
  for (const slice of slices) {
    for (const env of slice.environments) {
      const list = byEnvironment.get(env.environmentId) ?? [];
      list.push(env.status);
      byEnvironment.set(env.environmentId, list);
    }
  }
  // One status model: an environment's status is its measured health combined
  // with the issues that apply to it (its own and the system-wide ones), so
  // the environment subline never contradicts the banner.
  const scoped = owner.scopedStatuses ?? [];
  for (const issue of scoped) {
    if (issue.environmentId && !byEnvironment.has(issue.environmentId)) {
      byEnvironment.set(issue.environmentId, []);
    }
  }
  const environments = [...byEnvironment.entries()].map(
    ([environmentId, statuses]) => ({
      environmentId,
      status: resolveEnvironmentStatus({
        environmentId,
        healthStatus: worstStatus({ statuses }),
        issues: scoped,
      }),
    }),
  );

  // The ONE system status model (`resolveSystemStatus`, the same call the
  // Systems list makes): the triage verdict combined with the measured check
  // health. Triage alone could read better than the checks (an incident that
  // folded a check), and the page must never show a better status than the
  // Systems list does for the same system.
  const measured = okValues(
    contributed.filter((outcome) => outcome.sourceId === HEALTH_SOURCE_ID),
  ).flatMap((v) => (v.status ? [v.status.status] : []));
  const status = resolveSystemStatus({
    issueStatus: owner.status,
    healthStatus: worstStatus({ statuses: measured }),
  });
  const ownerDecides = status === owner.status;

  const fallback = slices
    .filter((slice) => slice.status === status && slice.since)
    .toSorted((a, b) => compareSinceAsc(a.since, b.since))[0];
  const since = (ownerDecides ? owner.since : null) ?? fallback?.since ?? null;
  const sinceEnvironmentId =
    ownerDecides && owner.since
      ? owner.sinceEnvironmentId
      : (fallback?.sinceEnvironmentId ?? null);

  return [
    ...contributed.map((outcome) =>
      outcome.outcome === "ok"
        ? { ...outcome, value: { ...outcome.value, status: undefined } }
        : outcome,
    ),
    {
      sourceId: statusOutcome.sourceId,
      label: statusOutcome.label,
      outcome: "ok",
      value: {
        status: {
          status,
          since,
          sinceEnvironmentId,
          environments,
        },
      },
    },
  ];
}
