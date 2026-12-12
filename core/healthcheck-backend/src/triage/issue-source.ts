import { countLabel, resolveRoute } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  healthCheckAccess,
  healthcheckRoutes,
  HEALTHCHECK_SIGNAL_SOURCE_ID,
  type HealthcheckSignalStatuses,
  type SystemHealthStatusResponse } from "@checkstack/healthcheck-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
  type TriageSeverity,
} from "@checkstack/triage-common";
import type {
  TriageChangeNotifier,
  TriageIssueSource,
} from "@checkstack/triage-backend";
import {
  applyFailingSince,
  parseCheckDedupeKey,
  type FailingSinceReader,
} from "./failing-since";

/**
 * The triage issue kind this plugin reports.
 */
export const CHECK_TRIAGE_KIND = defineTriageIssueKind({
  id: "check",
  label: "Check",
  reason: "Failing check",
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

type CheckStatus = SystemHealthStatusResponse["checkStatuses"][number];
type SliceStatus = CheckStatus["slices"][number];

const severityOf = (status: string): TriageSeverity | null => {
  if (status === "unhealthy") return "error";
  if (status === "degraded") return "warn";
  return null;
};

const ENV_LESS = "\u0000";

/** Display name of one slice's location (core or a satellite). */
const locationOf = (slice: SliceStatus): string =>
  slice.sourceId === null ? "core" : (slice.sourceLabel ?? slice.sourceId);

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
        since: null,
      };

      const failing = check.slices.filter((s) => severityOf(s.status));
      if (failing.length === 0) {
        drafts.push({
          ...base,
          dedupeKey: `${check.configurationId}:`,
          severity: checkSeverity,
          detail: check.status === "unhealthy" ? "Unhealthy" : "Degraded",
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
        const verdict = severity === "error" ? "Unhealthy" : "Degraded";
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
 * The health-check triage source: reads the candidate systems (durable,
 * identical on every pod), resolves their statuses through the shared cache
 * and reports one issue per failing check and environment. Access is gated
 * centrally by triage on `healthcheck.status` (global rule or a team grant on
 * the system).
 */
export function createHealthcheckTriageSource({
  candidateSource,
  cache,
  sinceReader,
  notifier,
  now = () => new Date(),
}: {
  candidateSource: HealthcheckCandidateSource;
  cache: HealthcheckStatusCacheReader;
  /** Start of each failing check's streak (one bulk query); omit to leave `since` unknown. */
  sinceReader?: FailingSinceReader;
  notifier?: TriageChangeNotifier;
  now?: () => Date;
}): TriageIssueSource {
  return {
    sourceId: HEALTHCHECK_SIGNAL_SOURCE_ID,
    title: "Health checks",
    kind: CHECK_TRIAGE_KIND,
    accessRule: healthCheckAccess.status,
    // Status is system-attached data with no grants of its own: a caller
    // without the global status rule is gated on READ access to the system
    // (a team role on it, or a role inherited by its checks).
    resourceType: catalogResourceTypes.system,
    readAll: async () => {
      const systemIds = await candidateSource.getUnhealthyCandidateSystemIds();
      if (systemIds.length === 0) return [];
      const all = await cache.readBulk(systemIds);
      const drafts = deriveHealthcheckTriageDrafts({ statuses: all });
      if (!sinceReader || drafts.length === 0) return drafts;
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
        return applyFailingSince({ drafts, since });
      } catch {
        // "Since" is a nicety: never let it fail the issue read.
        return drafts;
      }
    },
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}
