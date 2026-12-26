import { createRuleGatedAccessResolver, type NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import { countLabel, resolveRoute, type InferClient } from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import type { NotificationApi } from "@checkstack/notification-common";
import {
  SLO_DIGEST_RESOURCE,
  createSloDigestSubject,
  formatAvailability,
  sloAccess,
  sloDigestAlertType,
  sloDigestCollapseKey,
  sloDigestTarget,
  sloRoutes,
  SLO_TIER_WORD,
} from "@checkstack/slo-common";
import type { WeeklyDigestPayload } from "./weekly-digest";

/** The notification the weekly SLO digest sends to its followers. */
export interface SloDigestNotification {
  title: string;
  body: string;
  importance: "info" | "warning";
  collapseKey: string;
  action: { label: string; url: string };
  fields: Array<{ name: string; value: string; inline: boolean }>;
}

/** `99.95%`: availability and budget with two decimals at most. */
function percent(value: number): string {
  return `${Number(value.toFixed(2))}%`;
}

/**
 * Build the digest notification. Pure, so wording and importance are pinned by
 * tests. `systemNames` maps the system ids the digest names to display names;
 * a system without one was deleted since, and says so.
 *
 * Importance is `warning` while any objective breaches, so a quiet-hours
 * follower still gets a bad week through the normal rules, never `critical`:
 * a weekly summary must not bypass quiet hours.
 */
export function buildSloDigestNotification({
  digest,
  systemNames,
}: {
  digest: WeeklyDigestPayload;
  systemNames: ReadonlyMap<string, string>;
}): SloDigestNotification {
  const name = (systemId: string) => systemNames.get(systemId) ?? "A deleted system";
  const lines = [
    `Of ${digest.totalObjectives} SLOs, ${digest.healthyCount} are on target, ${digest.atRiskCount} at risk and ${digest.breachingCount} missed.`,
  ];
  if (digest.topPerformers.length > 0) {
    lines.push(
      "",
      "**Best performers**",
      ...digest.topPerformers.map(
        (p) =>
          `- ${name(p.systemName)}: up ${formatAvailability({ value: p.availability })}%` +
          (p.streakDays > 0 ? `, ${countLabel({ count: p.streakDays, singular: "day" })} on target` : ""),
      ),
    );
  }
  if (digest.worstPerformers.length > 0) {
    lines.push(
      "",
      "**Least downtime left**",
      ...digest.worstPerformers.map(
        (p) =>
          `- ${name(p.systemName)}: ${percent(p.budgetRemainingPercent)} of the allowed downtime left, up ${formatAvailability({ value: p.availability })}%`,
      ),
    );
  }
  return {
    title:
      digest.breachingCount > 0
        ? `Weekly SLO digest: ${digest.breachingCount} missed`
        : "Weekly SLO digest",
    body: lines.join("\n"),
    importance: digest.breachingCount > 0 ? "warning" : "info",
    collapseKey: sloDigestCollapseKey(SLO_DIGEST_RESOURCE.key),
    action: { label: "Open SLOs", url: resolveRoute(sloRoutes.routes.overview) },
    fields: [
      { name: SLO_TIER_WORD.healthy, value: String(digest.healthyCount), inline: true },
      { name: SLO_TIER_WORD["at-risk"], value: String(digest.atRiskCount), inline: true },
      { name: SLO_TIER_WORD.breaching, value: String(digest.breachingCount), inline: true },
    ],
  };
}

/** The system ids a digest names (best and worst performers). */
export function digestSystemIds({ digest }: { digest: WeeklyDigestPayload }): string[] {
  return [
    ...new Set([
      ...digest.topPerformers.map((p) => p.systemName),
      ...digest.worstPerformers.map((p) => p.systemName),
    ]),
  ];
}

/**
 * Send the digest to everyone who follows the "All SLOs" digest resource (or
 * everything). The notification service decides who receives it (follows,
 * mutes, read access) and how (channels, quiet hours, digest schedule).
 */
export async function deliverSloDigest({
  digest,
  notificationClient,
  resolveSystemNames,
}: {
  digest: WeeklyDigestPayload;
  notificationClient: Pick<InferClient<typeof NotificationApi>, "notifyFollowers">;
  resolveSystemNames: (systemIds: string[]) => Promise<Map<string, string>>;
}): Promise<void> {
  const systemNames = await resolveSystemNames(digestSystemIds({ digest }));
  await notificationClient.notifyFollowers({
    alertTypeId: sloDigestAlertType.id,
    about: [sloDigestAlertType.about(sloDigestTarget, SLO_DIGEST_RESOURCE.key)],
    subjects: [
      createSloDigestSubject({
        id: SLO_DIGEST_RESOURCE.key,
        name: SLO_DIGEST_RESOURCE.label,
        url: resolveRoute(sloRoutes.routes.overview),
      }),
    ],
    ...buildSloDigestNotification({ digest, systemNames }),
  });
}

/** The auth S2S procedures the digest access resolver needs. */
export type SloDigestAuthClient = Pick<
  InferClient<typeof AuthApi>,
  "filterUsersByAccessRule" | "filterTeamsVouchedByManagers"
>;

/**
 * Who may read (follow and receive) the SLO digest: holders of the
 * GLOBAL SLO read rule, or the manage rule that implies it. The digest
 * summarizes every objective and names systems, so a team-scoped reader who
 * only sees some SLOs does not get it. A team channel gets it only while a
 * current manager of the team holds the rule.
 */
export function createSloDigestAccessResolver({
  authClient,
}: {
  authClient: SloDigestAuthClient;
}): NotificationResourceAccessResolver {
  return createRuleGatedAccessResolver({
    targetTypeIds: [sloDigestTarget.id],
    readRule: sloAccess.slo.read,
    authClient,
  });
}
