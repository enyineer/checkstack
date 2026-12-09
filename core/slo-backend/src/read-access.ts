import {
  filterCatalogIdsForCaller,
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "@checkstack/catalog-common";
import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import {
  pluginMetadata,
  sloAccess,
  sloResourceTypes,
} from "@checkstack/slo-common";

/**
 * Handler-enforced read visibility for the cross-system SLO lists
 * (`listObjectives`, `getStreaks`, `getRecentMilestones`). Their outputs carry
 * no top-level id the `listKey` post-filter could use, so the contracts are
 * `global: true` and the handler narrows the rows here. Pinned by
 * `read-access.test.ts`.
 *
 * A row is visible when the caller can READ its catalog system AND (for rows
 * tied to an objective) READ the objective itself - so team-private SLOs and
 * team-private systems stay hidden from callers without access, while
 * globally-readable ones are unchanged (anonymous callers follow the
 * anonymous role and never see team-private objectives or systems).
 */

/** Caller-readable subset of SLO objective ids. Fails closed. */
export async function readableObjectiveIds({
  user,
  auth,
  ids,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  ids: Iterable<string>;
}): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Set();
  if (user?.type === "service") return new Set(unique);
  const ruleId = qualifyAccessRuleId(pluginMetadata, sloAccess.slo.read);
  try {
    if (!user) {
      const anon = await auth.getAnonymousAccessRules();
      if (!isRuleGranted({ granted: anon, rule: ruleId })) return new Set();
      // Anonymous holds no team grants: team-private objectives stay hidden.
      return new Set(
        await auth.filterPublicObjectIds({
          objectType: sloResourceTypes.slo,
          objectIds: unique,
        }),
      );
    }
    const rules = user.accessRules ?? [];
    return new Set(
      await auth.listAccessibleObjectIds({
        userId: user.id,
        userType: user.type,
        objectType: sloResourceTypes.slo,
        objectIds: unique,
        action: "read",
        hasGlobalAccess: isRuleGranted({ granted: rules, rule: ruleId }),
      }),
    );
  } catch {
    return new Set();
  }
}

/**
 * Filter rows to those whose system (and objective, when present) the caller
 * can read.
 */
export async function filterSloRowsForCaller<T>({
  user,
  auth,
  rows,
  getSystemId,
  getObjectiveId,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  rows: T[];
  getSystemId: (row: T) => string;
  getObjectiveId?: (row: T) => string;
}): Promise<T[]> {
  if (rows.length === 0) return rows;
  const [systems, objectives] = await Promise.all([
    filterCatalogIdsForCaller({
      user,
      auth,
      kind: "system",
      ids: rows.map((row) => getSystemId(row)),
    }),
    getObjectiveId
      ? readableObjectiveIds({
          user,
          auth,
          ids: rows.map((row) => getObjectiveId(row)),
        })
      : null,
  ]);
  return rows.filter(
    (row) =>
      systems.has(getSystemId(row)) &&
      (!objectives || !getObjectiveId || objectives.has(getObjectiveId(row))),
  );
}

/**
 * Whether the caller may read the SYSTEM an objective belongs to. The
 * per-objective reads (`getObjective`, `getDowntimeEvents`, `getDailySnapshots`)
 * are scoped by the objective's own grant, which a team-private system does not
 * imply, so the handler also requires system read: private systems propagate to
 * their SLOs. An SLO has exactly one system, so "any linked system" is that one.
 * Fails closed.
 */
export async function canReadObjectiveSystem({
  user,
  auth,
  systemId,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  systemId: string;
}): Promise<boolean> {
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: [systemId],
  });
  return readable.has(systemId);
}
