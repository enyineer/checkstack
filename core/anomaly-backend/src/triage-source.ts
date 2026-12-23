import { resolveRoute, statusKindOrUndefined, systemFilterHref } from "@checkstack/common";
import {
  anomalyAccess,
  anomalyDirectionWord,
  anomalyFieldPhrase,
  anomalyHeadline,
  anomalyRoutes,
  anomalyStateToKind,
  describeAnomalyObservation,
  type AnomalyDirectionWord,
  type metricAnomalyProblem,
  pluginMetadata,
} from "@checkstack/anomaly-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
} from "@checkstack/triage-common";
import type {
  TriageChangeNotifier,
  TriageEarlySignals,
  TriageIssueSource,
} from "@checkstack/triage-backend-api";
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";
import type { ProblemEvidenceOf, ProblemKeyOf } from "@checkstack/problems-common";
import type { ActiveTriageAnomalyRow } from "./service";

/**
 * The triage issue kind this plugin reports.
 */
/** The qualified id of this plugin's triage issue source. */
export const ANOMALY_TRIAGE_SOURCE_ID = "anomaly.issues";

export const ANOMALY_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "anomaly",
  label: "Anomaly",
  reason: "Anomaly",
});

/** The slice of `AnomalyService` the source needs. */
export interface ActiveAnomalyReader {
  getActiveTriageAnomalies(args: {
    states: ReadonlyArray<"anomaly" | "suspicious">;
  }): Promise<ActiveTriageAnomalyRow[]>;
}

type ProblemKey = ProblemKeyOf<typeof metricAnomalyProblem>;
type ProblemEvidence = ProblemEvidenceOf<typeof metricAnomalyProblem>;

/** What the source needs of the "Metric anomaly" problem handle: ONE batched lookup. */
export type AnomalyProblemFinder = Pick<
  ProblemKindHandle<ProblemKey, ProblemEvidence>,
  "findActiveMany" | "dedupeKeyOf"
>;

/** At most this many metric names are spelled out in a folded issue's detail. */
const DETAIL_FIELD_LIMIT = 3;

/**
 * The rule that gates the issue's links (the problem page and the anomalies
 * page). There is no global "read problems" rule: a problem is readable per
 * KIND, and the metric-anomaly kind's gate is the anomaly feed rule AND read
 * access to the system. Triage already requires system read for the issue, so
 * the feed rule is the one a caller still has to hold.
 */
const LINK_RULE = anomalyAccess.feed.read.qualifiedId;

/** One (system, check, environment): every confirmed anomalous field of it. */
interface AnomalyGroup {
  systemId: string;
  configurationId: string;
  environmentId: string | null;
  rows: ActiveTriageAnomalyRow[];
}

const groupKeyOf = ({
  systemId,
  configurationId,
  environmentId,
}: {
  systemId: string;
  configurationId: string;
  environmentId: string | null;
}): string => `${systemId}|${configurationId}|${environmentId ?? ""}`;

/** The dedupe key of a check's anomaly issue: `configurationId:environmentId`. */
const dedupeKeyOf = ({
  configurationId,
  environmentId,
}: {
  configurationId: string;
  environmentId: string | null;
}): string => `${configurationId}:${environmentId ?? ""}`;

/**
 * PURE: fold confirmed anomalies per (system, check, environment), so a check
 * with three anomalous metrics is ONE issue, not three. Suspicious and
 * recovered rows are not issues.
 */
export function foldAnomalyRows({
  rows,
}: {
  rows: readonly ActiveTriageAnomalyRow[];
}): AnomalyGroup[] {
  const groups = new Map<string, AnomalyGroup>();
  for (const row of rows) {
    if (row.state !== "anomaly") continue;
    const environmentId = row.environmentId ?? null;
    const key = groupKeyOf({ ...row, environmentId });
    const group = groups.get(key) ?? {
      systemId: row.systemId,
      configurationId: row.configurationId,
      environmentId,
      rows: [],
    };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

const directionOf = (row: ActiveTriageAnomalyRow): AnomalyDirectionWord =>
  anomalyDirectionWord({ observed: row.observedValue, baseline: row.baselineValue });

/** The problem key of one anomalous field, exactly as the detectors report it. */
export function problemKeyOf({ row }: { row: ActiveTriageAnomalyRow }): ProblemKey {
  return {
    systemId: row.systemId,
    environmentId: row.environmentId ?? null,
    configurationId: row.configurationId,
    fieldPath: row.fieldPath,
    anomalyKind: row.kind,
  };
}

/**
 * ONE batched lookup of the open metric-anomaly problems of every folded
 * field. A group links to its oldest open problem. A lookup that fails (or
 * finds nothing) links to nothing: the caller falls back to the anomalies page.
 */
export async function findProblemHrefs({
  finder,
  groups,
}: {
  finder: AnomalyProblemFinder | undefined;
  groups: readonly AnomalyGroup[];
}): Promise<Map<string, string>> {
  const hrefs = new Map<string, string>();
  const refs = groups.flatMap((group) =>
    group.rows.map((row) => ({ groupKey: groupKeyOf(group), key: problemKeyOf({ row }) })),
  );
  if (!finder || refs.length === 0) return hrefs;
  let found;
  try {
    found = await finder.findActiveMany(refs.map((ref) => ref.key));
  } catch {
    // A link is a nicety: never fail the issue read over it.
    return hrefs;
  }
  const oldest = new Map<string, Date>();
  for (const ref of refs) {
    const problem = found.get(finder.dedupeKeyOf({ key: ref.key }));
    if (!problem) continue;
    const { groupKey } = ref;
    const seen = oldest.get(groupKey);
    if (seen && seen <= problem.openedAt) continue;
    oldest.set(groupKey, problem.openedAt);
    hrefs.set(groupKey, problem.href);
  }
  return hrefs;
}

/** The "observed X vs normal Y" text of a folded issue (a list of metrics when several). */
function detailOf({ rows }: { rows: readonly ActiveTriageAnomalyRow[] }): string {
  if (rows.length === 1) {
    const [row] = rows;
    return describeAnomalyObservation({
      fieldPath: row.fieldPath,
      observedValue: row.observedValue,
      baselineValue: row.baselineValue,
    });
  }
  const phrases = rows.map((row) =>
    anomalyFieldPhrase({ fieldPath: row.fieldPath, kind: row.kind, direction: directionOf(row) }),
  );
  const shown = phrases.slice(0, DETAIL_FIELD_LIMIT).join(", ");
  const more = phrases.length - DETAIL_FIELD_LIMIT;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

/**
 * Pure deriver: ONE triage issue per (check, environment) of a system, holding
 * every confirmed anomalous field of it. The title is the human metric phrase
 * ("Response time above normal", or "3 metrics unusual"), the detail "observed
 * X vs normal Y", and `since` the earliest start among the fields (stable
 * across re-evaluations, because the rows keep their start). It links to the
 * open problem when there is one (`problemHrefs`, keyed like {@link findProblemHrefs}),
 * else to the anomalies page of the system.
 */
export function deriveAnomalyTriageDrafts({
  rows,
  problemHrefs = new Map(),
}: {
  rows: readonly ActiveTriageAnomalyRow[];
  problemHrefs?: ReadonlyMap<string, string>;
}): TriageIssueDraft[] {
  return foldAnomalyRows({ rows }).map((group): TriageIssueDraft => {
    const problemHref = problemHrefs.get(groupKeyOf(group)) ?? null;
    const fallbackHref = systemFilterHref({
      route: anomalyRoutes.routes.index,
      systemId: group.systemId,
    });
    const since = group.rows
      .map((row) => row.startedAt)
      .toSorted()
      .at(0);
    return {
      systemId: group.systemId,
      dedupeKey: dedupeKeyOf(group),
      kind: ANOMALY_TRIAGE_KIND.id,
      severity: "warn",
      status: statusKindOrUndefined(anomalyStateToKind({ state: "anomaly" })),
      title: anomalyHeadline({
        fields: group.rows.map((row) => ({
          fieldPath: row.fieldPath,
          kind: row.kind,
          direction: directionOf(row),
        })),
      }),
      detail: detailOf({ rows: group.rows }),
      since: since ?? null,
      environmentId: group.environmentId,
      href: problemHref ?? fallbackHref,
      problemHref,
      accessRule: LINK_RULE,
    };
  });
}

/**
 * PURE: the early signals (unconfirmed, "suspicious" anomalies): one draft per
 * (system, check, environment). They are never issues, so triage only counts
 * their systems.
 */
export function deriveEarlySignalDrafts({
  rows,
}: {
  rows: readonly ActiveTriageAnomalyRow[];
}): TriageIssueDraft[] {
  const seen = new Map<string, TriageIssueDraft>();
  for (const row of rows) {
    if (row.state !== "suspicious") continue;
    const environmentId = row.environmentId ?? null;
    const key = groupKeyOf({ ...row, environmentId });
    if (seen.has(key)) continue;
    seen.set(key, {
      systemId: row.systemId,
      dedupeKey: dedupeKeyOf({ configurationId: row.configurationId, environmentId }),
      kind: ANOMALY_TRIAGE_KIND.id,
      severity: "info",
      title: "Early signal",
      since: row.startedAt,
      environmentId,
    });
  }
  return [...seen.values()];
}

/** Where "Review" goes for early signals: the Early signals view, on the system when there is one. */
export function earlySignalsHref({
  systemIds,
}: {
  systemIds: readonly string[];
}): string | null {
  if (systemIds.length === 0) return null;
  if (systemIds.length === 1) {
    return systemFilterHref({
      route: anomalyRoutes.routes.index,
      systemId: systemIds[0],
      query: { view: "early" },
    });
  }
  return `${resolveRoute(anomalyRoutes.routes.index)}?view=early`;
}

/**
 * The anomaly triage source. Confirmed anomalies (unsuppressed, from the shared
 * Postgres table) are issues, folded per check and environment; unconfirmed
 * ones are early signals only (a suspicion is silent: it never notifies, so it
 * must not read as a problem). Triage gates both on `anomaly_feed.read` (global
 * rule) or, for a caller without it, on READ access to the anomaly's SYSTEM:
 * anomalies have no grants of their own, so a team role on a system (which
 * covers its anomalies) is what a team-only member's gate resolves.
 */
export function createAnomalyTriageSource({
  service,
  problems,
  notifier,
}: {
  service: ActiveAnomalyReader;
  /** The metric-anomaly problem handle, to link each issue to its open problem. */
  problems?: AnomalyProblemFinder;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  const earlySignals: TriageEarlySignals = {
    readAll: async () =>
      deriveEarlySignalDrafts({
        rows: await service.getActiveTriageAnomalies({ states: ["suspicious"] }),
      }),
    href: earlySignalsHref,
  };
  return {
    sourceId: ANOMALY_TRIAGE_SOURCE_ID,
    title: "Anomalies",
    kinds: [ANOMALY_TRIAGE_KIND],
    accessRule: anomalyAccess.feed.read,
    resourceType: catalogResourceTypes.system,
    readAll: async () => {
      const rows = await service.getActiveTriageAnomalies({ states: ["anomaly"] });
      const problemHrefs = await findProblemHrefs({
        finder: problems,
        groups: foldAnomalyRows({ rows }),
      });
      return deriveAnomalyTriageDrafts({ rows, problemHrefs });
    },
    earlySignals,
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}
