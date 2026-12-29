import type { PolicyWarning } from "@checkstack/oncall-common";
import { policyTargetsOf } from "./validation";

/** The contract returns no more than this many. */
const MAX_WARNINGS = 500;

/** A warning for each of these people no channel outside the app can reach. */
export async function unreachableWarnings({
  userIds,
  usersWithoutAlertChannel,
  userNames,
}: {
  userIds: string[];
  usersWithoutAlertChannel(args: { userIds: string[] }): Promise<string[]>;
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
}): Promise<PolicyWarning[]> {
  const people = [...new Set(userIds)];
  if (people.length === 0) return [];
  const found = await usersWithoutAlertChannel({ userIds: people });
  const unreachable = found.slice(0, MAX_WARNINGS);
  if (unreachable.length === 0) return [];
  const names = await userNames({ ids: unreachable });
  return unreachable.map((userId) => {
    const name = names.get(userId) ?? null;
    return {
      kind: "no-alert-channel",
      userId,
      name,
      message: `${name ?? "This person"} has no working notification channel outside Checkstack, so an alert only appears in the app. Ask them to set up a channel in their notification settings.`,
    };
  });
}

/**
 * The people a policy reaches directly (a person target) or through a NATIVE
 * schedule it names (its layer participants) who do not hold the page operate
 * rule. They are still paged and may acknowledge every page they are paged on
 * (`acknowledgeNotifiedPage`), but cannot answer other pages or
 * resolve. Reported on save and before it, so the person who
 * edits the policy learns it instead of finding out during an incident. People
 * no channel outside the app reaches are reported as well.
 *
 * Teams and external-provider schedules are not expanded: their members are
 * resolved at page time. A person is NOT warned about when they can operate
 * pages in either way the platform grants it: the GLOBAL operate rule (role
 * assignments), or a team grant that reaches the operate level (Responder or
 * higher) on a system THE POLICY IS ATTACHED TO (a system attachment, the
 * member systems of a group attachment, the systems a team attachment's team
 * owns or edits; see {@link attachedSystemIdsOf}). A Responder grant on an
 * unrelated system does not count: that person could not operate this
 * policy's pages. A policy that is attached to nothing yet (`attachedSystemIds`
 * is null, e.g. while it is being written) cannot be judged per system, so
 * the check falls back to a Responder grant on ANY system. Pinned per kind of
 * holder by `policy-warnings.test.ts`.
 */
export async function computePolicyWarnings({
  levels,
  nativeScheduleParticipants,
  attachedSystemIds,
  usersWithOperate,
  usersWithTeamOperate,
  usersWithoutAlertChannel,
  userNames,
}: {
  levels: Parameters<typeof policyTargetsOf>[0]["levels"];
  nativeScheduleParticipants(args: {
    scheduleIds: string[];
  }): Promise<string[]>;
  /**
   * The systems the policy is attached to (groups and teams already resolved),
   * or null when it is attached to nothing yet.
   */
  attachedSystemIds: string[] | null;
  /** Of these users, the ones holding the page operate rule through their roles. */
  usersWithOperate(args: { userIds: string[] }): Promise<string[]>;
  /**
   * Of these users, the ones with a team grant at the operate level on at
   * least one of `systemIds`; `null` means any system (unattached policy).
   */
  usersWithTeamOperate(args: {
    userIds: string[];
    systemIds: string[] | null;
  }): Promise<string[]>;
  /** Of these users, the ones no channel outside the app can reach. */
  usersWithoutAlertChannel(args: { userIds: string[] }): Promise<string[]>;
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
}): Promise<PolicyWarning[]> {
  const { scheduleIds, userIds } = policyTargetsOf({ levels });
  const everyone = [
    ...new Set([
      ...userIds,
      ...(await nativeScheduleParticipants({ scheduleIds })),
    ]),
  ];
  if (everyone.length === 0) return [];
  const unreachable = await unreachableWarnings({
    userIds: everyone,
    usersWithoutAlertChannel,
    userNames,
  });
  const operators = new Set(await usersWithOperate({ userIds: everyone }));
  const withoutRule = everyone.filter((id) => !operators.has(id));
  const responders = new Set(
    withoutRule.length === 0
      ? []
      : await usersWithTeamOperate({
          userIds: withoutRule,
          systemIds: attachedSystemIds,
        }),
  );
  const lacking = withoutRule.filter((id) => !responders.has(id));
  if (lacking.length === 0) return unreachable;
  const names = await userNames({ ids: lacking });
  const nameOf = (userId: string) => names.get(userId) ?? null;
  // Nobody hears an alert that arrives nowhere, so that comes first.
  return [
    ...unreachable,
    ...lacking.map((userId) => ({
      kind: "cannot-operate-pages" as const,
      userId,
      name: nameOf(userId),
      message: `${nameOf(userId) ?? "This person"} may not respond to on-call alerts (no role and no team Responder grant on a system this policy is attached to). They are still alerted and can acknowledge the alerts sent to them, but not other alerts, and they cannot resolve them.`,
    })),
  ].slice(0, MAX_WARNINGS);
}

/**
 * The systems an escalation policy reaches through its attachments: a system
 * attachment is that system, a group attachment its member systems, a team
 * attachment the systems the team owns or edits. Null when the policy has no
 * attachment at all.
 */
export async function attachedSystemIdsOf({
  attachments,
  groupMembership,
  systemIdsOfTeams,
}: {
  attachments: Array<{
    targetKind: "system" | "group" | "team";
    targetId: string;
  }>;
  groupMembership(): Promise<Map<string, string[]>>;
  systemIdsOfTeams(args: { teamIds: string[] }): Promise<string[]>;
}): Promise<string[] | null> {
  if (attachments.length === 0) return null;
  const ids = new Set<string>();
  const groupIds = new Set<string>();
  const teamIds: string[] = [];
  for (const a of attachments) {
    if (a.targetKind === "system") ids.add(a.targetId);
    else if (a.targetKind === "group") groupIds.add(a.targetId);
    else teamIds.push(a.targetId);
  }
  if (groupIds.size > 0) {
    const membership = await groupMembership();
    for (const groupId of groupIds) {
      for (const systemId of membership.get(groupId) ?? []) ids.add(systemId);
    }
  }
  if (teamIds.length > 0) {
    for (const systemId of await systemIdsOfTeams({ teamIds }))
      ids.add(systemId);
  }
  return [...ids];
}

/** Ids per `auth.listAccessibleObjectIds` call (the contract caps it at 500). */
export const ACCESS_CHECK_BATCH = 500;

/** Splits `items` into consecutive batches of at most `size`. */
export function chunked<T>({
  items,
  size,
}: {
  items: T[];
  size: number;
}): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}
