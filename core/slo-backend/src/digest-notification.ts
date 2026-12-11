import { isAccessRuleSatisfied, resolveRoute, type InferClient } from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import type { NotificationApi } from "@checkstack/notification-common";
import type {
  NotificationReadPrincipal,
  NotificationResourceAccessResolver,
} from "@checkstack/notification-backend";
import {
  SLO_DIGEST_RESOURCE,
  createSloDigestSubject,
  sloAccess,
  sloDigestAlertType,
  sloDigestCollapseKey,
  sloDigestTarget,
  sloRoutes,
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
 * an id without a name is shown as is.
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
  const name = (systemId: string) => systemNames.get(systemId) ?? systemId;
  const lines = [
    `Of ${digest.totalObjectives} SLOs, ${digest.healthyCount} are healthy, ${digest.atRiskCount} at risk and ${digest.breachingCount} breaching.`,
  ];
  if (digest.topPerformers.length > 0) {
    lines.push(
      "",
      "**Best performers**",
      ...digest.topPerformers.map(
        (p) =>
          `- ${name(p.systemName)}: ${percent(p.availability)} available` +
          (p.streakDays > 0 ? `, ${p.streakDays} day streak` : ""),
      ),
    );
  }
  if (digest.worstPerformers.length > 0) {
    lines.push(
      "",
      "**Least error budget left**",
      ...digest.worstPerformers.map(
        (p) =>
          `- ${name(p.systemName)}: ${percent(p.budgetRemainingPercent)} of the budget left, ${percent(p.availability)} available`,
      ),
    );
  }
  return {
    title:
      digest.breachingCount > 0
        ? `Weekly SLO digest: ${digest.breachingCount} breaching`
        : "Weekly SLO digest",
    body: lines.join("\n"),
    importance: digest.breachingCount > 0 ? "warning" : "info",
    collapseKey: sloDigestCollapseKey(SLO_DIGEST_RESOURCE.key),
    action: { label: "Open SLOs", url: resolveRoute(sloRoutes.routes.overview) },
    fields: [
      { name: "Healthy", value: String(digest.healthyCount), inline: true },
      { name: "At risk", value: String(digest.atRiskCount), inline: true },
      { name: "Breaching", value: String(digest.breachingCount), inline: true },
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
    alertTypeId: sloDigestAlertType.alertTypeId,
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

/** The auth S2S procedure the digest access resolver needs. */
export type SloDigestAuthClient = Pick<
  InferClient<typeof AuthApi>,
  "filterUsersByAccessRule"
>;

/**
 * Who may read (follow and receive) the SLO digest: holders of the
 * GLOBAL SLO read rule, or the manage rule that implies it. The digest
 * summarizes every objective and names systems, so a team-scoped reader who
 * only sees some SLOs does not get it.
 */
export function createSloDigestAccessResolver({
  authClient,
}: {
  authClient: SloDigestAuthClient;
}): NotificationResourceAccessResolver {
  const readRule = sloAccess.slo.read;
  const manageRule = sloAccess.slo.manage;
  return {
    targetTypeIds: [sloDigestTarget.targetTypeId],
    async filterReadable({ targetTypeId, principals, resourceKeys }) {
      const result = new Map<string, Set<string>>();
      if (targetTypeId !== sloDigestTarget.targetTypeId) return result;
      const readers = await globalReaders({ principals, authClient, readRule, manageRule });
      for (const principal of principals) {
        if (readers.has(principal.userId)) {
          result.set(principal.userId, new Set(resourceKeys));
        }
      }
      return result;
    },
  };
}

async function globalReaders({
  principals,
  authClient,
  readRule,
  manageRule,
}: {
  principals: readonly NotificationReadPrincipal[];
  authClient: SloDigestAuthClient;
  readRule: typeof sloAccess.slo.read;
  manageRule: typeof sloAccess.slo.manage;
}): Promise<Set<string>> {
  const readers = new Set<string>();
  const unknown: string[] = [];
  for (const principal of principals) {
    if (principal.accessRules === undefined) {
      unknown.push(principal.userId);
    } else if (isAccessRuleSatisfied(principal.accessRules, readRule)) {
      readers.add(principal.userId);
    }
  }
  if (unknown.length > 0) {
    const [withRead, withManage] = await Promise.all([
      authClient.filterUsersByAccessRule({ userIds: unknown, accessRule: readRule.qualifiedId }),
      authClient.filterUsersByAccessRule({ userIds: unknown, accessRule: manageRule.qualifiedId }),
    ]);
    for (const id of [...withRead, ...withManage]) readers.add(id);
  }
  return readers;
}
