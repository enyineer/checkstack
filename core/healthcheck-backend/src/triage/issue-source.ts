import { countLabel, resolveRoute, STATUS_WORD, unknownName } from "@checkstack/common";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
  healthcheckRoutes,
  type HealthcheckSignalStatuses,
  type SystemHealthStatusResponse, pluginMetadata } from "@checkstack/healthcheck-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
  type TriageSeverity,
} from "@checkstack/triage-common";
import type {
  TriageChangeNotifier,
  TriageIssueSource,
} from "@checkstack/triage-backend-api";
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";
import type {
  HealthCheckProblemEvidence,
  HealthCheckProblemKey,
} from "@checkstack/healthcheck-common";
import {
  applyFailingSince,
  parseCheckDedupeKey,
  type FailingSinceReader,
} from "./failing-since";

/** The qualified id of this plugin's triage issue source. */
export const HEALTHCHECK_TRIAGE_SOURCE_ID = "healthcheck.issues";

/**
 * The triage issue kind this plugin reports.
 */
export const CHECK_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "check",
  label: "Check",
  reason: "Failing check",
  canReportDown: true,
  countsForVisitors: true,
});

/**
 * The slice of `HealthCheckService` the source needs: the candidate set for
 * the global problem scan (systems with at least one enabled check
 * association). Narrowed so the source is unit-testable without a database.
 */
export interface HealthcheckCandidateSource {
  getUnhealthyCandidateSystemIds(): Promise<string[]>;
}

/**
 * The slice of `HealthCheckCache` the source reads through. Routing the scan
 * through the SHARED cache reuses the warm badge/dashboard entries instead of
 * deriving every system's status from the runs table on each poll.
 */
export interface HealthcheckStatusCacheReader {
  readBulk(systemIds: string[]): Promise<HealthcheckSignalStatuses>;
}

/**
 * What the source needs of the "Health check failing" problem handle: ONE
 * batched lookup of the open problems of every failing check.
 */
export type HealthcheckProblemFinder = Pick<
  ProblemKindHandle<HealthCheckProblemKey, HealthCheckProblemEvidence>,
  "findActiveMany" | "dedupeKeyOf"
>;

type CheckStatus = SystemHealthStatusResponse["checkStatuses"][number];
type SliceStatus = CheckStatus["slices"][number];

const severityOf = (status: string): TriageSeverity | null => {
  if (status === "unhealthy") return "error";
  if (status === "degraded") return "warn";
  return null;
};

const ENV_LESS = "\u0000";

/**
 * The rule that gates the problem link. There is no global "read problems"
 * rule: the "Health check failing" kind is readable by whoever can read the
 * system AND its health status, so the status rule is the one left to hold.
 */
const PROBLEM_LINK_RULE = healthCheckAccess.status.qualifiedId;

/** Display name of one slice's location (core or a satellite). */
const locationOf = (slice: SliceStatus): string =>
  slice.sourceId === null ? "core" : (slice.sourceLabel ?? unknownName({ thing: "satellite" }));

/**
 * Pure deriver: one triage issue per failing (check, environment) pair.
 *
 * A check that fans out to several environments and fails in two reports two
 * issues (each carrying its `environmentId`), so the Home environment filter
 * and the per-environment dedupe both work. Locations (core / satellites) of
 * the same environment collapse into one issue whose detail names the failing
 * locations. A check with no slice breakdown falls back to one env-less issue.
 *
 * An incident-only override (all checks green, status forced by an incident) is
 * NOT reported here: the incident source owns that issue.
 */
export function deriveHealthcheckTriageDrafts({
  statuses,
}: {
  statuses: HealthcheckSignalStatuses;
}): TriageIssueDraft[] {
  const drafts: TriageIssueDraft[] = [];
  const linkRule = healthCheckAccess.configuration.manage.qualifiedId;

  for (const [systemId, status] of Object.entries(statuses)) {
    if (!status) continue;
    for (const check of status.checkStatuses) {
      const checkSeverity = severityOf(check.status);
      if (!checkSeverity) continue;

      const href = resolveRoute(healthcheckRoutes.routes.historyDetail, {
        systemId,
        configId: check.configurationId,
      });
      const base = {
        systemId,
        kind: CHECK_TRIAGE_KIND.id,
        title: check.configurationName,
        href,
        accessRule: linkRule,
        gateResourceId: check.configurationId,
        since: null,
      };

      const failing = check.slices.filter((s) => severityOf(s.status));
      if (failing.length === 0) {
        drafts.push({
          ...base,
          dedupeKey: `${check.configurationId}:`,
          severity: checkSeverity,
          detail: check.status === "unhealthy" ? STATUS_WORD.down : STATUS_WORD.degraded,
        });
        continue;
      }

      const byEnv = new Map<string, SliceStatus[]>();
      for (const slice of failing) {
        const key = slice.environmentId ?? ENV_LESS;
        const list = byEnv.get(key) ?? [];
        list.push(slice);
        byEnv.set(key, list);
      }
      for (const [envKey, slices] of byEnv) {
        const environmentId = envKey === ENV_LESS ? null : envKey;
        const severity: TriageSeverity = slices.some(
          (s) => s.status === "unhealthy",
        )
          ? "error"
          : "warn";
        const totalInEnv = check.slices.filter(
          (s) => (s.environmentId ?? ENV_LESS) === envKey,
        ).length;
        const verdict = severity === "error" ? STATUS_WORD.down : STATUS_WORD.degraded;
        const detail =
          totalInEnv > 1
            ? `${verdict} from ${slices.map((s) => locationOf(s)).join(", ")} (${slices.length} of ${countLabel({ count: totalInEnv, singular: "location" })})`
            : verdict;
        drafts.push({
          ...base,
          dedupeKey: `${check.configurationId}:${environmentId ?? ""}`,
          severity,
          detail,
          environmentId,
        });
      }
    }
  }
  return drafts;
}

/**
 * PURE: link each draft to the open problem of its check, and fill a missing
 * `since` from that problem's open time. A draft with a problem links to the
 * problem page (gated on the problem kind's rule, the status rule); one
 * without keeps the check-history link (gated on the manage rule).
 */
export function applyOpenProblems({
  drafts,
  problems,
  dedupeKeyOf,
}: {
  drafts: readonly TriageIssueDraft[];
  /** The open problems, keyed by dedupe key (a draft without one has none). */
  problems: ReadonlyMap<string, { href: string; openedAt: Date }>;
  /** The dedupe key of a draft's problem (the handle's `dedupeKeyOf`). */
  dedupeKeyOf: (args: { draft: TriageIssueDraft }) => string;
}): TriageIssueDraft[] {
  return drafts.map((draft) => {
    const problem = problems.get(dedupeKeyOf({ draft }));
    if (!problem) return draft;
    return {
      ...draft,
      href: problem.href,
      problemHref: problem.href,
      accessRule: PROBLEM_LINK_RULE,
      since: draft.since ?? problem.openedAt.toISOString(),
    };
  });
}

/** The problem key of a draft, exactly as the run reporter reports it. */
export function problemKeyOf({
  draft,
}: {
  draft: TriageIssueDraft;
}): HealthCheckProblemKey {
  const { configurationId, environmentId } = parseCheckDedupeKey({
    dedupeKey: draft.dedupeKey,
  });
  return { configurationId, systemId: draft.systemId, environmentId };
}

/**
 * The health-check triage source: reads the candidate systems (durable,
 * identical on every pod), resolves their statuses through the shared cache
 * and reports one issue per failing check and environment. Every issue carries
 * `since` (the start of its failing streak, one bulk query) and, when the
 * check has an open problem, links to it (one batched lookup). Access is gated
 * centrally by triage on `healthcheck.status`, decided on each check.
 */
export function createHealthcheckTriageSource({
  candidateSource,
  cache,
  sinceReader,
  problems,
  notifier,
  now = () => new Date(),
}: {
  candidateSource: HealthcheckCandidateSource;
  cache: HealthcheckStatusCacheReader;
  /**
   * Start of each failing check's streak (one bulk query). REQUIRED: an issue
   * without a start reads "since now" on every poll, which is never true.
   */
  sinceReader: FailingSinceReader;
  /**
   * The handle of the check problem kind, resolved when read: the plugin binds
   * it in `init`, after this source registers. `undefined` links nothing.
   */
  problems?: () => HealthcheckProblemFinder | undefined;
  notifier?: TriageChangeNotifier;
  now?: () => Date;
}): TriageIssueSource {
  return {
    id: HEALTHCHECK_TRIAGE_SOURCE_ID,
    label: "Health checks",
    kinds: [CHECK_TRIAGE_KIND],
    accessRule: healthCheckAccess.status,
    // Each issue names a check, so it is gated on the CHECK (`gateResourceId`):
    // a check a team marked private stays hidden, and a team role on a system
    // reaches the checks of that system. Triage narrows by system on top.
    resourceType: healthCheckResourceTypes.configuration,
    readAll: async () => {
      const systemIds = await candidateSource.getUnhealthyCandidateSystemIds();
      if (systemIds.length === 0) return [];
      const all = await cache.readBulk(systemIds);
      let drafts = deriveHealthcheckTriageDrafts({ statuses: all });
      if (drafts.length === 0) return drafts;
      try {
        const since = await sinceReader.readFailingSince({
          systemIds: [...new Set(drafts.map((d) => d.systemId))],
          configurationIds: [
            ...new Set(
              drafts.map(
                (d) =>
                  parseCheckDedupeKey({ dedupeKey: d.dedupeKey }).configurationId,
              ),
            ),
          ],
          now: now(),
        });
        drafts = applyFailingSince({ drafts, since });
      } catch {
        // "Since" must never fail the issue read; the problem's open time
        // below still fills it when there is one.
      }
      const finder = problems?.();
      if (!finder) return drafts;
      try {
        const found = await finder.findActiveMany(
          drafts.map((draft) => problemKeyOf({ draft })),
        );
        return applyOpenProblems({
          drafts,
          problems: found,
          dedupeKeyOf: ({ draft }) => finder.dedupeKeyOf({ key: problemKeyOf({ draft }) }),
        });
      } catch {
        // A link is a nicety: never fail the issue read over it.
        return drafts;
      }
    },
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}
