import {
  filterCatalogIdsForCaller,
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "@checkstack/catalog-common";

/**
 * Handler-enforced catalog visibility that the contract modes cannot express
 * (pinned by `group-visibility.test.ts`):
 *
 * - Groups are a shared browse facet (`listGroups` is `global: true`), but their
 *   `systemIds` must not disclose systems the caller cannot read. Unreadable
 *   member ids are stripped and counted in `hiddenSystemCount` so callers that
 *   must reason about the WHOLE group (e.g. the status-page publish gate in
 *   `assertCatalogResourcesReadable`) can still refuse a group with hidden
 *   members.
 * - `addSystemToGroup` is authorized by MANAGE on the system; the caller must
 *   additionally be able to READ the target group, so a team-private group
 *   cannot be joined (or probed) by outsiders. Globally-readable groups keep
 *   working for everyone who could already see them.
 */

/** Strip member ids not in `readable`; set `hiddenSystemCount` when any were. */
export function scopeGroupMembers<G extends { systemIds: string[] }>({
  groups,
  readable,
}: {
  groups: G[];
  readable: ReadonlySet<string>;
}): Array<G & { hiddenSystemCount?: number }> {
  return groups.map((group) => {
    const visible = group.systemIds.filter((id) => readable.has(id));
    if (visible.length === group.systemIds.length) return group;
    return {
      ...group,
      systemIds: visible,
      hiddenSystemCount: group.systemIds.length - visible.length,
    };
  });
}

/** Resolve the caller's readable member systems and scope the groups. */
export async function scopeGroupsForCaller<G extends { systemIds: string[] }>({
  user,
  auth,
  groups,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  groups: G[];
}): Promise<Array<G & { hiddenSystemCount?: number }>> {
  if (user?.type === "service") return groups;
  const memberIds = groups.flatMap((g) => g.systemIds);
  if (memberIds.length === 0) return groups;
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: memberIds,
  });
  return scopeGroupMembers({ groups, readable });
}

/** Whether the caller may READ the group (team-private groups included). */
export async function canReadGroup({
  user,
  auth,
  groupId,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  groupId: string;
}): Promise<boolean> {
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "group",
    ids: [groupId],
  });
  return readable.has(groupId);
}
