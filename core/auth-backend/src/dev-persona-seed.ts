import { inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { buildDevPersonaSeed, type DevPersonaSeed } from "@checkstack/common";
import type { AuthCache } from "./auth-cache";
import { VIEWER_ROLE_ID } from "./role-ids";
import { RoleMembershipStore } from "./role-membership-store";
import * as schema from "./schema";

/**
 * Dev-only seed behind `checkstack-dev --as editor|viewer` (it runs only with
 * `CHECKSTACK_DEV_AUTH=true`; the production auth path never reaches it).
 *
 * The personas are REAL users of this plugin: a `user` row, a `user_role` row
 * for the built-in viewer role, and for the editor a `user_team` row plus a
 * type-level `creator` grant (the same `relation_tuple` the Teams UI writes)
 * on every create-capable resource type loaded in the instance. Because they
 * are ordinary rows, `enrichUserPrincipal`, the relation-tuple engine and the
 * gate facts treat them exactly as in production, which is the point.
 *
 * Idempotent: every insert is `ON CONFLICT DO NOTHING`, so a re-run (every
 * dev-server restart) never duplicates or overwrites anything an author has
 * since edited by hand in the Teams UI.
 */
export async function seedDevPersonas({
  database,
  createCapableTypes,
  authCache,
}: {
  database: SafeDatabase<typeof schema>;
  createCapableTypes: readonly string[];
  authCache: AuthCache;
}): Promise<DevPersonaSeed> {
  const seed = buildDevPersonaSeed({
    createCapableTypes,
    viewerRoleId: VIEWER_ROLE_ID,
  });
  const now = new Date();

  await database
    .insert(schema.user)
    .values(
      seed.users.map((persona) => ({
        ...persona,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing();
  // Roles go through the membership store (it owns cache invalidation). Only
  // a persona with NO role row yet gets its seeded role, so a role an author
  // later changes in the UI survives every restart.
  const personaIds = seed.users.map((persona) => persona.id);
  const holders = await database
    .select({ userId: schema.userRole.userId })
    .from(schema.userRole)
    .where(inArray(schema.userRole.userId, personaIds));
  const hasRoles = new Set(holders.map((row) => row.userId));
  const roleStore = new RoleMembershipStore(database, authCache);
  for (const userId of personaIds) {
    if (hasRoles.has(userId)) continue;
    await roleStore.syncUserRoles({
      userId,
      addRoleIds: seed.userRoles
        .filter((row) => row.userId === userId)
        .map((row) => row.roleId),
      removeRoleIds: [],
    });
  }
  await database.insert(schema.team).values(seed.teams).onConflictDoNothing();
  await database
    .insert(schema.userTeam)
    .values(seed.userTeams)
    .onConflictDoNothing();
  if (seed.tuples.length > 0) {
    await database
      .insert(schema.relationTuple)
      .values(seed.tuples)
      .onConflictDoNothing();
  }

  return seed;
}
