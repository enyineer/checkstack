import type { InferClient } from "@checkstack/common";
import { CatalogApi } from "./rpc-contract";

type CatalogClient = InferClient<typeof CatalogApi>;

/** True for an RPC error the router raises when the caller lacks the rule. */
function isForbidden(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "FORBIDDEN"
  );
}

/**
 * Which of the given systems and groups the (typically USER- or run-as-scoped)
 * catalog client can NOT read. Catalog owns this check because it owns
 * systems and groups. Two reads in all, whatever the number of ids: the
 * caller's readable systems (`listSystems`, the read-scoped cached list) and
 * the groups (`listGroups`).
 *
 * - A system is unreadable when the caller's read scope does not contain it
 *   (an id that does not exist counts as unreadable too).
 * - A group is unreadable when the caller cannot see it, when any member is
 *   hidden from the caller (`hiddenSystemCount`), or when a listed member is
 *   not readable. A visible group with hidden members is NOT fully readable:
 *   a consumer bound to the whole group would otherwise act on systems the
 *   caller cannot see.
 *
 * A caller without the read rule at all (FORBIDDEN) can read none of them;
 * any other error propagates.
 */
export async function listUnreadableCatalogResources(args: {
  client: CatalogClient;
  systemIds?: ReadonlyArray<string>;
  groupIds?: ReadonlyArray<string>;
}): Promise<{ systemIds: string[]; groupIds: string[] }> {
  const requestedSystemIds = [...new Set(args.systemIds)];
  const requestedGroupIds = [...new Set(args.groupIds)];

  const groups =
    requestedGroupIds.length > 0
      ? await args.client.listGroups().catch((error: unknown) => {
          if (isForbidden(error)) return [];
          throw error;
        })
      : [];
  const groupsById = new Map(groups.map((group) => [group.id, group]));

  const systemsToCheck = new Set(requestedSystemIds);
  for (const groupId of requestedGroupIds) {
    for (const systemId of groupsById.get(groupId)?.systemIds ?? []) {
      systemsToCheck.add(systemId);
    }
  }
  const readableSystemIds = new Set<string>();
  if (systemsToCheck.size > 0) {
    const listed = await args.client.listSystems().catch((error: unknown) => {
      if (isForbidden(error)) return { systems: [] };
      throw error;
    });
    for (const system of listed.systems) readableSystemIds.add(system.id);
  }

  const unreadableGroupIds = requestedGroupIds.filter((groupId) => {
    const group = groupsById.get(groupId);
    if (!group) return true;
    if ((group.hiddenSystemCount ?? 0) > 0) return true;
    return group.systemIds.some((systemId) => !readableSystemIds.has(systemId));
  });
  return {
    systemIds: requestedSystemIds.filter((id) => !readableSystemIds.has(id)),
    groupIds: unreadableGroupIds,
  };
}

/**
 * Verify that the given (typically USER-scoped) catalog client can READ every
 * listed system, and every MEMBER system of every listed group. Throws when
 * any is inaccessible (groups are reported first). Status-page widgets that
 * bind catalog resources delegate their publish-time "cannot expose what you
 * cannot see" gate to it; see {@link listUnreadableCatalogResources} for the
 * per-id form and the exact rules.
 */
export async function assertCatalogResourcesReadable(args: {
  client: CatalogClient;
  systemIds?: string[];
  groupIds?: string[];
}): Promise<void> {
  const unreadable = await listUnreadableCatalogResources(args);
  if (unreadable.groupIds.length > 0) {
    throw new Error(
      "You can only publish widgets bound to groups you can access.",
    );
  }
  if (unreadable.systemIds.length > 0) {
    throw new Error(
      "You can only publish widgets bound to systems you can access.",
    );
  }
}
