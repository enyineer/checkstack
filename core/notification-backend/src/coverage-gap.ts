import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { FOLLOW_EVERYTHING } from "@checkstack/notification-common";
import type { TriageCoverageGap } from "@checkstack/triage-backend-api";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** Resource keys per query: stays far below Postgres' bind-parameter limit. */
export const ROUTE_QUERY_BATCH = 5000;
/** The same ceiling `loadFollowGraph` uses when it walks up the parents. */
const MAX_ANCESTOR_DEPTH = 8;

function chunks<T>({ items, size }: { items: readonly T[]; size: number }): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    out.push(items.slice(start, start + size));
  }
  return out;
}

/** Teams whose follows reach someone: they own a verified, enabled channel. */
async function teamsWithDeliverableChannel({ db }: { db: Db }): Promise<string[]> {
  const rows = await db
    .selectDistinct({ teamId: schema.notificationTeamChannels.teamId })
    .from(schema.notificationTeamChannels)
    .where(
      and(
        eq(schema.notificationTeamChannels.enabled, true),
        isNotNull(schema.notificationTeamChannels.verifiedAt),
      ),
    );
  return rows.map((row) => row.teamId);
}

/**
 * Which of `resourceKeys` carry an explicit FOLLOW that reaches someone: a
 * person's follow, or a follow of a team that owns a verified, enabled
 * channel. Mutes do not count. Resource keys are ids (UUIDs), unique across
 * target types, so the type is not part of the lookup.
 */
async function followedKeys({
  db,
  resourceKeys,
  deliverableTeamIds,
}: {
  db: Db;
  resourceKeys: readonly string[];
  deliverableTeamIds: readonly string[];
}): Promise<Set<string>> {
  const followed = new Set<string>();
  for (const batch of chunks({ items: resourceKeys, size: ROUTE_QUERY_BATCH })) {
    const people = await db
      .selectDistinct({ key: schema.notificationFollows.resourceKey })
      .from(schema.notificationFollows)
      .where(
        and(
          inArray(schema.notificationFollows.resourceKey, batch),
          eq(schema.notificationFollows.mode, "follow"),
        ),
      );
    for (const row of people) followed.add(row.key);
    if (deliverableTeamIds.length === 0) continue;
    const teams = await db
      .selectDistinct({ key: schema.notificationTeamFollows.resourceKey })
      .from(schema.notificationTeamFollows)
      .where(
        and(
          inArray(schema.notificationTeamFollows.resourceKey, batch),
          eq(schema.notificationTeamFollows.mode, "follow"),
          inArray(schema.notificationTeamFollows.teamId, [...deliverableTeamIds]),
        ),
      );
    for (const row of teams) followed.add(row.key);
  }
  return followed;
}

/** True when anyone (a person, or a team with a working channel) follows everything. */
async function isEverythingFollowed({
  db,
  deliverableTeamIds,
}: {
  db: Db;
  deliverableTeamIds: readonly string[];
}): Promise<boolean> {
  const [person] = await db
    .select({ key: schema.notificationFollows.resourceKey })
    .from(schema.notificationFollows)
    .where(
      and(
        eq(schema.notificationFollows.targetTypeId, FOLLOW_EVERYTHING.targetTypeId),
        eq(schema.notificationFollows.resourceKey, FOLLOW_EVERYTHING.resourceKey),
        eq(schema.notificationFollows.mode, "follow"),
      ),
    )
    .limit(1);
  if (person) return true;
  if (deliverableTeamIds.length === 0) return false;
  const [team] = await db
    .select({ key: schema.notificationTeamFollows.resourceKey })
    .from(schema.notificationTeamFollows)
    .where(
      and(
        eq(schema.notificationTeamFollows.targetTypeId, FOLLOW_EVERYTHING.targetTypeId),
        eq(schema.notificationTeamFollows.resourceKey, FOLLOW_EVERYTHING.resourceKey),
        eq(schema.notificationTeamFollows.mode, "follow"),
        inArray(schema.notificationTeamFollows.teamId, [...deliverableTeamIds]),
      ),
    )
    .limit(1);
  return team !== undefined;
}

/**
 * The ids of `resourceIds` that have NO alert route.
 *
 * A resource has an alert route when a notification about it can reach
 * someone, because an explicit FOLLOW (not a mute) covers it:
 *
 * - a person follows it, or follows a group above it (any depth, up to 8
 *   levels, through the stored parent edges), or follows everything; or
 * - a team follows it, a group above it or everything, AND that team owns at
 *   least one verified, enabled team channel (a follow without a working
 *   channel reaches nobody).
 *
 * Mutes and narrower settings (alert types, minimum importance,
 * environments) do not change the answer: the resource is still routed to
 * someone. The cost is a constant number of set-based reads (never one per
 * resource): the follows of the ids, then one parent lookup and one follow
 * lookup per level above them.
 */
export async function listResourceIdsWithoutAlertRoute({
  db,
  resourceIds,
}: {
  db: Db;
  resourceIds: readonly string[];
}): Promise<string[]> {
  if (resourceIds.length === 0) return [];
  const deliverableTeamIds = await teamsWithDeliverableChannel({ db });
  if (await isEverythingFollowed({ db, deliverableTeamIds })) return [];

  const routed = await followedKeys({ db, resourceKeys: resourceIds, deliverableTeamIds });

  // Walk up the groups: an ancestor that is followed routes every descendant.
  // `ancestorsOf` maps a resource key to the keys directly above it.
  const ancestorsOf = new Map<string, Set<string>>();
  let frontier: string[] = resourceIds.filter((id) => !routed.has(id));
  const visited = new Set<string>(resourceIds);
  const followedAncestors = new Set<string>();
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && frontier.length > 0; depth++) {
    const parentKeys = new Set<string>();
    for (const batch of chunks({ items: frontier, size: ROUTE_QUERY_BATCH })) {
      const edges = await db
        .select({
          child: schema.notificationResourceParents.childResourceKey,
          parent: schema.notificationResourceParents.parentResourceKey,
        })
        .from(schema.notificationResourceParents)
        .where(inArray(schema.notificationResourceParents.childResourceKey, batch));
      for (const edge of edges) {
        const above = ancestorsOf.get(edge.child) ?? new Set<string>();
        above.add(edge.parent);
        ancestorsOf.set(edge.child, above);
        parentKeys.add(edge.parent);
      }
    }
    const fresh = [...parentKeys].filter((key) => !visited.has(key));
    for (const key of fresh) visited.add(key);
    for (const key of await followedKeys({ db, resourceKeys: fresh, deliverableTeamIds })) {
      followedAncestors.add(key);
    }
    // Keep climbing only through ancestors that are not themselves followed.
    frontier = fresh.filter((key) => !followedAncestors.has(key));
  }

  const reachesFollow = (key: string, seen: Set<string>): boolean => {
    for (const above of ancestorsOf.get(key) ?? []) {
      if (followedAncestors.has(above)) return true;
      if (seen.has(above)) continue;
      seen.add(above);
      if (reachesFollow(above, seen)) return true;
    }
    return false;
  };
  return resourceIds.filter((id) => !routed.has(id) && !reachesFollow(id, new Set([id])));
}

/**
 * Home's "without alert route" gap: systems of the scope that nobody would be
 * told about (see {@link listResourceIdsWithoutAlertRoute}). The link (built by
 * triage) opens the systems list filtered to exactly these systems
 * (`?coverage=notification.no-alert-route`), where each system's Follow control adds a
 * route.
 */
export function createNoAlertRouteCoverageGap({ db }: { db: Db }): TriageCoverageGap {
  return {
    id: "notification.no-alert-route",
    label: "without alert route",
    order: 30,
    describe: async ({ systemIds }) => ({
      systemIds: await listResourceIdsWithoutAlertRoute({ db, resourceIds: systemIds }),
    }),
  };
}
