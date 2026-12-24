import {
  overallStatusLabel,
  statusKindToPublic,
  type PublicStatus,
} from "@checkstack/status-page-common";
import { worstStatus, type StatusKind } from "@checkstack/common";
import {
  resolveSystemStatus,
  type ScopedIssueStatus,
} from "@checkstack/triage-common";

/**
 * Pure status mapping for the status-page health widgets. The INTERNAL health
 * enum is never exposed; it is mapped onto the public vocabulary here. How many
 * systems become one status is the status page's own rule (`rollupOverallStatus`).
 */

/** The banner's default title: the same words the page header uses. */
export function statusBannerTitle(status: PublicStatus): string {
  return overallStatusLabel(status);
}

/** The internal health enum as the app's status vocabulary. */
export function healthToStatusKind(
  internal: "healthy" | "degraded" | "unhealthy" | string,
): StatusKind {
  switch (internal) {
    case "healthy": {
      return "up";
    }
    case "degraded": {
      return "degraded";
    }
    case "unhealthy": {
      return "down";
    }
    default: {
      return "nodata";
    }
  }
}

/**
 * A system's PUBLIC status on a status page: the app's ONE system status
 * (`resolveSystemStatus`: the worst of the triage issue verdict and the measured
 * health, the rule Home, the Systems list and the system page use) mapped onto
 * the public vocabulary. So an open major incident reads `degraded`, a critical
 * one or a failing check `major_outage`, and an in-progress maintenance
 * `maintenance`, exactly as the signed-in app shows that system.
 *
 * `issues` are the system's triage issues; when the page publishes a specific
 * environment set only the environment-less issues and those of a published
 * environment count (an incident on staging does not darken a prod-only page).
 */
export function resolvePublicSystemStatus({
  health,
  issues,
  publishedEnvironmentIds,
}: {
  /** What the checks measure (env-scoped when the page is); `undefined` = no checks answered. */
  health: StatusKind | undefined;
  issues: readonly ScopedIssueStatus[];
  publishedEnvironmentIds?: readonly string[];
}): PublicStatus {
  const scoped =
    publishedEnvironmentIds && publishedEnvironmentIds.length > 0
      ? issues.filter(
          (issue) =>
            !issue.environmentId ||
            publishedEnvironmentIds.includes(issue.environmentId),
        )
      : issues;
  return statusKindToPublic({
    kind: resolveSystemStatus({
      issueStatus:
        worstStatus({ statuses: scoped.map((issue) => issue.status) }) ?? null,
      healthStatus: health,
    }),
  });
}
