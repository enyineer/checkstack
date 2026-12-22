/**
 * The access rules that were granted to the old "Users" role by default (the
 * pre-1.0 `isDefault` flag on a rule), frozen as a historical fact.
 *
 * Only the one-time role conversion (`role-conversion.ts`) reads it, to tell an
 * UNCUSTOMIZED old Users role (its members move to Viewer) from a customized one
 * (kept exactly). The flag itself no longer exists on rules: nothing grants
 * access by default any more, new users get the Viewer preset. The list is
 * intentionally static: a database upgraded from an old version holds the old
 * Users role as it was, so the rules a NEW release adds must not count.
 *
 * Ids are qualified (`<pluginId>.<resource>.<level>`) and must never change.
 */
export const LEGACY_DEFAULT_RULE_IDS: readonly string[] = [
  "ai.chat.read",
  "ai.memory.read",
  "ai.skill.read",
  "anomaly.anomaly_feed.read",
  "api-docs.api-docs.read",
  "catalog.environment.read",
  "catalog.group.read",
  "catalog.system.read",
  "catalog.view.read",
  "dashboards.dashboard.read",
  "dashboards.published.read",
  "dependency.dependency.read",
  "gitops.kinds.read",
  "gitops.provenance.read",
  "healthcheck.healthcheck.status.read",
  "incident.incident.read",
  "maintenance.maintenance.read",
  "secrets.secret.read",
  "slo.slo.read",
  "statuspage.page.read",
  "statuspage.published.read",
  "triage.issues.read",
  "triage.wall.read",
];

/** The defaults above that only the 1.0 release candidates had: an old Users role never held them. */
const ADDED_IN_1_0_CANDIDATES: ReadonlySet<string> = new Set([
  "ai.chat.read",
  "ai.memory.read",
  "ai.skill.read",
  "triage.issues.read",
  "triage.wall.read",
]);

/** What an untouched Users role held on the last 0.x release. */
export const LEGACY_0X_DEFAULT_RULE_IDS: readonly string[] = LEGACY_DEFAULT_RULE_IDS.filter(
  (id) => !ADDED_IN_1_0_CANDIDATES.has(id),
);
