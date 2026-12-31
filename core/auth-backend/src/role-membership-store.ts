import { and, eq, exists, inArray, lt, ne, sql, isNull } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import type {
  SafeDatabase,
  ScopedQueryRunner,
} from "@checkstack/backend-api";
import * as schema from "./schema";
import { ADMIN_ROLE_ID, ANONYMOUS_ROLE_ID, LEGACY_USERS_ROLE_ID, VIEWER_ROLE_ID } from "./role-ids";
import type { AuthCache } from "./auth-cache";
import type { RoleBasePreset } from "@checkstack/auth-common";
import type { RoleConversionPlan } from "./role-conversion";

/** A role's definition as stored: base preset, capability grants and raw extra rules. */
export interface RoleDefinitionWrite {
  basePreset: RoleBasePreset;
  /** Capabilities granted on top of the base preset. */
  addedCapabilityIds: readonly string[];
  /** Capabilities of the base preset taken away. */
  removedCapabilityIds: readonly string[];
  /** Raw access rule ids held in addition to the capabilities. */
  extraRuleIds: readonly string[];
}

function capabilityRows({
  roleId,
  definition,
}: {
  roleId: string;
  definition: RoleDefinitionWrite;
}): { roleId: string; capabilityId: string; effect: "add" | "remove" }[] {
  return [
    ...definition.addedCapabilityIds.map((capabilityId) => ({
      roleId,
      capabilityId,
      effect: "add" as const,
    })),
    ...definition.removedCapabilityIds.map((capabilityId) => ({
      roleId,
      capabilityId,
      effect: "remove" as const,
    })),
  ];
}

/**
 * The single sanctioned writer of the three role-membership tables - `role`,
 * `role_access_rule`, and `user_role`.
 *
 * ## Why this exists (enforced-by-design cache invalidation)
 *
 * `readEnrichedUser` serves authorization from the shared auth caches of
 * `user -> roles` and `role -> access-rule ids` (see `auth-cache.ts`). Those
 * caches are correct across horizontally-scaled pods ONLY if every mutation of
 * the underlying tables evicts the affected entries. Scattering that duty across
 * handlers makes it easy for a future mutation site to forget - a silent
 * authorization-staleness bug.
 *
 * This store makes forgetting impossible: the DB write and its invalidation are
 * the SAME method. The {@link AuthCache} is a REQUIRED constructor argument, so a
 * caller cannot perform a write without also wiring the invalidation. The
 * `no-direct-role-membership-writes` lint rule forbids raw `.insert/.update/
 * .delete` on these tables anywhere else in `auth-backend`, so this store is the
 * only door.
 *
 * Cross-pod coherence comes from the SHARED cache backend: with a distributed
 * provider (Redis) an `invalidate` is a `delete` every pod sees immediately, so
 * no application-level broadcast is needed (the old `authHooks.*Invalidated` /
 * `coreHooks.anonymousAccessRulesInvalidated` hooks were removed). The cache TTL
 * is only a natural-refresh safety net.
 */
/** Serializes every write that can take the Admin role away from somebody. */
const ADMINISTRATORS_LOCK_KEY = 4_242_043;

/** Long after the last pod of the old release stopped. */
const OLD_POD_LIFETIME_MS = 24 * 60 * 60 * 1000;

export class RoleMembershipStore {
  constructor(
    private readonly db: SafeDatabase<typeof schema>,
    private readonly authCache: AuthCache,
  ) {}

  /**
   * Create a role with its definition (base preset, capability grants, extra
   * rules) in one transaction. No cache invalidation: a brand-new role (fresh
   * id) cannot be present in the `role -> rules` cache yet.
   */
  async createRole({
    id,
    name,
    description,
    definition,
  }: {
    id: string;
    name: string;
    description?: string;
    definition: RoleDefinitionWrite;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(schema.role).values({
        id,
        name,
        description: description || undefined,
        isSystem: false,
        basePreset: definition.basePreset,
      });
      const rows = capabilityRows({ roleId: id, definition });
      if (rows.length > 0) await tx.insert(schema.roleCapability).values(rows);
      if (definition.extraRuleIds.length > 0) {
        await tx.insert(schema.roleAccessRule).values(
          definition.extraRuleIds.map((accessRuleId) => ({
            roleId: id,
            accessRuleId,
          })),
        );
      }
    });
  }

  /**
   * Make sure a custom role holding `accessRuleIds` exists and that each of the
   * given applications has it. Applications that do not exist are left out.
   * Safe to repeat: an existing role, rule or membership is kept as it is.
   * No cache invalidation: application roles are not cached, and a role nobody
   * held before is not either.
   */
  async grantRulesToApplications({
    role,
    applicationIds,
    accessRuleIds,
  }: {
    role: { id: string; name: string; description: string };
    applicationIds: string[];
    accessRuleIds: string[];
  }): Promise<{ applicationIds: string[] }> {
    if (applicationIds.length === 0) return { applicationIds: [] };
    return await this.db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: schema.application.id })
        .from(schema.application)
        .where(inArray(schema.application.id, applicationIds));
      if (existing.length === 0) return { applicationIds: [] };
      await tx
        .insert(schema.role)
        .values({ ...role, isSystem: false, basePreset: "none" })
        .onConflictDoNothing();
      // A rule of a plugin that has not registered yet on a fresh database.
      await tx
        .insert(schema.accessRule)
        .values(accessRuleIds.map((id) => ({ id })))
        .onConflictDoNothing();
      await tx
        .insert(schema.roleAccessRule)
        .values(accessRuleIds.map((accessRuleId) => ({ roleId: role.id, accessRuleId })))
        .onConflictDoNothing();
      await tx
        .insert(schema.applicationRole)
        .values(existing.map(({ id }) => ({ applicationId: id, roleId: role.id })))
        .onConflictDoNothing();
      return { applicationIds: existing.map(({ id }) => id) };
    });
  }

  /**
   * Update a role's name/description and, when `definition` is provided,
   * REPLACE its definition (base preset, capability grants, extra rules) - all
   * in one transaction. Pass `definition: undefined` to leave the definition
   * untouched, which also skips cache invalidation since the effective rules did
   * not change. The role name is not cached, so a name-only update invalidates
   * nothing.
   */
  async updateRole({
    roleId,
    name,
    description,
    definition,
  }: {
    roleId: string;
    name?: string;
    description?: string | null;
    definition?: RoleDefinitionWrite;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const updates: {
        name?: string;
        description?: string | null;
        basePreset?: RoleBasePreset;
        accessChosenAt?: Date;
      } = {};
      if (name !== undefined) updates.name = name;
      if (description !== undefined) updates.description = description;
      if (definition !== undefined) updates.basePreset = definition.basePreset;
      // The choice is complete: the public defaults stop applying (see
      // `grantPublicDefaults`, which locks this row).
      if (definition !== undefined && roleId === ANONYMOUS_ROLE_ID) {
        updates.accessChosenAt = new Date();
      }
      if (Object.keys(updates).length > 0) {
        await tx.update(schema.role).set(updates).where(eq(schema.role.id, roleId));
      }
      if (definition !== undefined) {
        await tx
          .delete(schema.roleCapability)
          .where(eq(schema.roleCapability.roleId, roleId));
        const rows = capabilityRows({ roleId, definition });
        if (rows.length > 0) await tx.insert(schema.roleCapability).values(rows);
        await tx
          .delete(schema.roleAccessRule)
          .where(eq(schema.roleAccessRule.roleId, roleId));
        if (definition.extraRuleIds.length > 0) {
          await tx.insert(schema.roleAccessRule).values(
            definition.extraRuleIds.map((accessRuleId) => ({
              roleId,
              accessRuleId,
            })),
          );
        }
      }
    });

    if (definition !== undefined) {
      await this.authCache.invalidateRoleAccessRules(roleId);
      // Editing the anonymous role also changes what unauthenticated visitors
      // may do, which is cached separately (the anonymous-access-rules entry
      // `core/backend` reads through the shared cache).
      if (roleId === ANONYMOUS_ROLE_ID) {
        await this.authCache.invalidateAnonymousAccessRules();
      }
    }
  }

  /**
   * Delete a role: its capability grants, access-rule mappings, user and
   * application memberships, and the role row itself, in one transaction. Busts
   * both caches - the role's `role -> rules` entry, and the whole `user ->
   * roles` cache (the cascade changed the role set of every user that held it,
   * which we do not enumerate).
   */
  async deleteRole({ roleId }: { roleId: string }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(schema.roleCapability)
        .where(eq(schema.roleCapability.roleId, roleId));
      await tx
        .delete(schema.roleAccessRule)
        .where(eq(schema.roleAccessRule.roleId, roleId));
      await tx.delete(schema.userRole).where(eq(schema.userRole.roleId, roleId));
      await tx
        .delete(schema.applicationRole)
        .where(eq(schema.applicationRole.roleId, roleId));
      await tx.delete(schema.role).where(eq(schema.role.id, roleId));
    });

    await this.authCache.invalidateRoleAccessRules(roleId);
    await this.authCache.invalidateUserRoles();
  }

  /**
   * Whether an administrator is left once `userId` loses the Admin role; also
   * true when `userId` does not hold it. Call it inside the
   * transaction that takes the role from `userId`: the advisory lock is held
   * until that transaction ends, so two administrators who remove each other
   * at the same moment are handled one after the other and the second one sees
   * what the first one did, on every pod.
   */
  /**
   * Refuse, under the administrators lock, to stop the last administrator who
   * can sign in. Run it in the transaction that disables the account.
   */
  async assertNotLastAdministrator({
    runner,
    userId,
  }: {
    runner: ScopedQueryRunner<typeof schema>;
    userId: string;
  }): Promise<void> {
    const { anotherRemains } = await this.lockAndCheckAdministrators({ runner, userId });
    if (!anotherRemains) {
      throw new ORPCError("FORBIDDEN", {
        message:
          "This is the last administrator. Make another person an administrator first.",
      });
    }
  }

  private async lockAndCheckAdministrators({
    runner,
    userId,
  }: {
    runner: ScopedQueryRunner<typeof schema>;
    userId: string;
  }): Promise<{ anotherRemains: boolean }> {
    await runner.execute(sql`SELECT pg_advisory_xact_lock(${ADMINISTRATORS_LOCK_KEY})`);
    const own = await runner
      .select({ userId: schema.userRole.userId })
      .from(schema.userRole)
      .where(
        and(
          eq(schema.userRole.roleId, ADMIN_ROLE_ID),
          eq(schema.userRole.userId, userId),
        ),
      )
      .limit(1);
    if (own.length === 0) return { anotherRemains: true };
    const others = await runner
      .select({ userId: schema.userRole.userId })
      .from(schema.userRole)
      .innerJoin(schema.user, eq(schema.user.id, schema.userRole.userId))
      .where(
        and(
          eq(schema.userRole.roleId, ADMIN_ROLE_ID),
          ne(schema.userRole.userId, userId),
          isNull(schema.user.disabledAt),
        ),
      )
      .limit(1);
    return { anotherRemains: others.length > 0 };
  }

  /** Replace a user's entire role set in one transaction, then invalidate. */
  async setUserRoles({
    userId,
    roleIds,
  }: {
    userId: string;
    roleIds: string[];
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      if (!roleIds.includes(ADMIN_ROLE_ID)) {
        const { anotherRemains } = await this.lockAndCheckAdministrators({
          runner: tx,
          userId,
        });
        if (!anotherRemains) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "This is the last administrator. Make another person an administrator first.",
          });
        }
      }
      await tx.delete(schema.userRole).where(eq(schema.userRole.userId, userId));
      if (roleIds.length > 0) {
        await tx.insert(schema.userRole).values(
          roleIds.map((roleId) => ({ userId, roleId })),
        );
      }
    });

    await this.authCache.invalidateUserRoles(userId);
  }

  /**
   * Reconcile a user's managed role memberships during a directory login: add
   * the given roles they lack, remove the given managed roles they should no
   * longer have. Invalidates only when something actually changed (this runs on
   * every external login). Returns whether a change occurred.
   *
   * The last administrator keeps the Admin role even when the directory no
   * longer lists them: refusing the sign-in or taking the role would leave
   * nobody who can repair the mapping.
   */
  async syncUserRoles({
    userId,
    addRoleIds,
    removeRoleIds,
    onRolesAdded,
  }: {
    userId: string;
    addRoleIds: string[];
    removeRoleIds: string[];
    /**
     * Runs in the SAME transaction as the new roles, so that neither exists
     * without the other.
     */
    onRolesAdded?: (args: {
      tx: ScopedQueryRunner<typeof schema>;
    }) => Promise<void>;
  }): Promise<boolean> {
    if (addRoleIds.length === 0 && removeRoleIds.length === 0) return false;
    const changed = await this.db.transaction(async (tx) => {
      let removals = removeRoleIds;
      if (removeRoleIds.includes(ADMIN_ROLE_ID)) {
        const { anotherRemains } = await this.lockAndCheckAdministrators({
          runner: tx,
          userId,
        });
        if (!anotherRemains) {
          removals = removeRoleIds.filter((id) => id !== ADMIN_ROLE_ID);
        }
      }
      if (addRoleIds.length > 0) {
        // Two sign-ins of one person may add the same role at once.
        await tx
          .insert(schema.userRole)
          .values(addRoleIds.map((roleId) => ({ userId, roleId })))
          .onConflictDoNothing();
        await onRolesAdded?.({ tx });
      }
      if (removals.length > 0) {
        await tx
          .delete(schema.userRole)
          .where(
            and(
              eq(schema.userRole.userId, userId),
              inArray(schema.userRole.roleId, removals),
            ),
          );
      }
      return addRoleIds.length > 0 || removals.length > 0;
    });
    if (!changed) return false;

    await this.authCache.invalidateUserRoles(userId);
    return true;
  }

  /**
   * Grant a freshly-created user their initial roles, using the caller's
   * transaction/runner so it joins the user-creation transaction. NO cache
   * invalidation: the user is being created in this same operation and cannot be
   * present in the `user -> roles` cache yet.
   */
  async grantInitialRoles({
    runner,
    userId,
    roleIds,
  }: {
    runner: ScopedQueryRunner<typeof schema>;
    userId: string;
    roleIds: string[];
  }): Promise<void> {
    if (roleIds.length === 0) return;
    await runner.insert(schema.userRole).values(
      roleIds.map((roleId) => ({ userId, roleId })),
    );
  }

  /**
   * Delete all of a user's role memberships, using the caller's
   * transaction/runner so it joins the user-deletion transaction. The caller
   * invalidates the `user -> roles` entry after the commit: a browser of the
   * deleted user may still present a valid session copy.
   *
   * Throws for the last administrator, whose account therefore cannot be
   * deleted: the caller's transaction rolls back.
   */
  async deleteUserMemberships({
    runner,
    userId,
  }: {
    runner: ScopedQueryRunner<typeof schema>;
    userId: string;
  }): Promise<void> {
    const { anotherRemains } = await this.lockAndCheckAdministrators({
      runner,
      userId,
    });
    if (!anotherRemains) {
      throw new ORPCError("FORBIDDEN", {
        message:
          "The last administrator cannot be deleted. Make another person an administrator first.",
      });
    }
    await runner
      .delete(schema.userRole)
      .where(eq(schema.userRole.userId, userId));
  }

  /**
   * Remove `role_access_rule` rows referencing the given access-rule ids (used
   * when a deregistered plugin's access rules are cleaned up). Busts the whole
   * `role -> rules` cache, since the removed rules may have spanned many roles -
   * AND the separate anonymous-access-rules entry, since the removed rules may
   * have been granted to the anonymous role (a deregistered plugin's `public`
   * rule). Without the anon eviction, unauthenticated callers would keep the
   * removed grant in `core/backend`'s cache until the TTL.
   */
  async removeAccessRuleMappings({
    accessRuleIds,
  }: {
    accessRuleIds: string[];
  }): Promise<void> {
    if (accessRuleIds.length === 0) return;
    await this.db
      .delete(schema.roleAccessRule)
      .where(inArray(schema.roleAccessRule.accessRuleId, accessRuleIds));

    await this.authCache.invalidateRoleAccessRules();
    await this.authCache.invalidateAnonymousAccessRules();
  }

  /**
   * Run the one-time conversion of pre-1.0 roles to the capability model.
   *
   * Exactly one pod converts: the work happens in a transaction that first
   * takes a transaction-scoped advisory lock and then re-checks the durable
   * marker row, so a second pod blocks until the first commits and then sees the
   * marker and does nothing. `buildPlan` runs INSIDE the lock, against the
   * state the plan will be applied to. Returns the applied plan, or `undefined`
   * when the conversion had already run. Every role / membership cache is
   * evicted after the commit.
   */
  /** Whether an account is older than the conversion `markerKey` stands for. */
  async hasPeopleFromBefore({ markerKey }: { markerKey: string }): Promise<boolean> {
    const [row] = await this.db
      .select({ id: schema.user.id })
      .from(schema.user)
      .innerJoin(
        schema.accessModelMigration,
        and(
          eq(schema.accessModelMigration.key, markerKey),
          lt(schema.user.createdAt, schema.accessModelMigration.appliedAt),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async convertRolesOnce({
    markerKey,
    lockKey,
    buildPlan,
  }: {
    markerKey: string;
    lockKey: number;
    buildPlan: (runner: ScopedQueryRunner<typeof schema>) => Promise<RoleConversionPlan>;
  }): Promise<RoleConversionPlan | undefined> {
    const applied = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockKey})`);
      const [done] = await tx
        .select({ key: schema.accessModelMigration.key })
        .from(schema.accessModelMigration)
        .where(eq(schema.accessModelMigration.key, markerKey))
        .limit(1);
      if (done) return;

      const plan = await buildPlan(tx);

      for (const conversion of plan.conversions) {
        await tx
          .update(schema.role)
          .set({ basePreset: "none" })
          .where(eq(schema.role.id, conversion.roleId));
        await tx
          .delete(schema.roleCapability)
          .where(eq(schema.roleCapability.roleId, conversion.roleId));
        if (conversion.capabilityIds.length > 0) {
          await tx.insert(schema.roleCapability).values(
            conversion.capabilityIds.map((capabilityId) => ({
              roleId: conversion.roleId,
              capabilityId,
              effect: "add" as const,
            })),
          );
        }
        // Kept for pods of the old release, which know only these rows: people
        // keep their access and their messages until the last old pod is gone.
        await tx
          .update(schema.roleAccessRule)
          .set({ superseded: true })
          .where(eq(schema.roleAccessRule.roleId, conversion.roleId));
        if (conversion.extraRules.length > 0) {
          await tx
            .insert(schema.roleAccessRule)
            .values(
              conversion.extraRules.map((accessRuleId) => ({
                roleId: conversion.roleId,
                accessRuleId,
              })),
            )
            .onConflictDoUpdate({
              target: [schema.roleAccessRule.roleId, schema.roleAccessRule.accessRuleId],
              set: { superseded: false },
            });
        }
      }

      if (plan.clearAdminRules) {
        // Admin is the preset `*`; its per-rule rows only matter to old pods.
        await tx
          .update(schema.roleAccessRule)
          .set({ superseded: true })
          .where(eq(schema.roleAccessRule.roleId, "admin"));
      }

      if (plan.usersRole.kind === "replace-with-viewer") {
        await tx
          .insert(schema.role)
          .values({
            id: VIEWER_ROLE_ID,
            name: "Viewer",
            isSystem: true,
          })
          .onConflictDoNothing();
        await tx.execute(sql`
          INSERT INTO "user_role" ("user_id", "role_id")
          SELECT "user_id", ${VIEWER_ROLE_ID}::text FROM "user_role"
          WHERE "role_id" = ${LEGACY_USERS_ROLE_ID}
          ON CONFLICT DO NOTHING
        `);
        await tx.execute(sql`
          INSERT INTO "role_access_rule" ("role_id", "access_rule_id", "superseded")
          SELECT ${VIEWER_ROLE_ID}::text, "access_rule_id", true FROM "role_access_rule"
          WHERE "role_id" = ${LEGACY_USERS_ROLE_ID}
          ON CONFLICT DO NOTHING
        `);
        await tx.execute(sql`
          INSERT INTO "application_role" ("application_id", "role_id")
          SELECT "application_id", ${VIEWER_ROLE_ID}::text FROM "application_role"
          WHERE "role_id" = ${LEGACY_USERS_ROLE_ID}
          ON CONFLICT DO NOTHING
        `);
        await tx
          .delete(schema.userRole)
          .where(eq(schema.userRole.roleId, LEGACY_USERS_ROLE_ID));
        await tx
          .delete(schema.applicationRole)
          .where(eq(schema.applicationRole.roleId, LEGACY_USERS_ROLE_ID));
        await tx
          .delete(schema.roleCapability)
          .where(eq(schema.roleCapability.roleId, LEGACY_USERS_ROLE_ID));
        await tx
          .delete(schema.roleAccessRule)
          .where(eq(schema.roleAccessRule.roleId, LEGACY_USERS_ROLE_ID));
        await tx
          .delete(schema.role)
          .where(eq(schema.role.id, LEGACY_USERS_ROLE_ID));
      } else if (plan.usersRole.kind === "keep-as-custom") {
        // A customized Users role is now an ordinary, deletable custom role.
        await tx
          .update(schema.role)
          .set({ isSystem: false })
          .where(eq(schema.role.id, LEGACY_USERS_ROLE_ID));
      }

      await tx.insert(schema.accessModelMigration).values({ key: markerKey });
      return plan;
    });

    if (applied) {
      await this.authCache.invalidateRoleAccessRules();
      await this.authCache.invalidateUserRoles();
      await this.authCache.invalidateAnonymousAccessRules();
    }
    return applied;
  }

  /**
   * Delete the grants kept for pods of the old release, once those are long
   * gone. They grant nothing, so when exactly this happens does not matter.
   */
  async dropSupersededRules({ markerKey }: { markerKey: string }): Promise<void> {
    const old = this.db
      .select({ key: schema.accessModelMigration.key })
      .from(schema.accessModelMigration)
      .where(
        and(
          eq(schema.accessModelMigration.key, markerKey),
          lt(schema.accessModelMigration.appliedAt, new Date(Date.now() - OLD_POD_LIFETIME_MS)),
        ),
      );
    await this.db
      .delete(schema.roleAccessRule)
      .where(and(eq(schema.roleAccessRule.superseded, true), exists(old)));
  }
}
