import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { PRESET_ROLES, countLabel } from "@checkstack/common";
import * as schema from "./schema";
import type { AuthCache } from "./auth-cache";
import {
  ADMIN_ROLE_ID,
  ANONYMOUS_ROLE_ID,
  APPLICATIONS_ROLE_ID,
  isPresetRoleId,
} from "./role-ids";
import {
  loadEffectiveRoleRules,
  type CapabilityRegistryProvider,
} from "./role-rules";

/**
 * Idempotently create the built-in system roles: the four presets (Admin,
 * Viewer, Responder, Editor), the Anonymous (guest) role and the Applications
 * role. Runs during plugin init against a cold cache, so no invalidation is
 * needed. The presets are read-only and computed live from the capability
 * registry; their rows only exist so users and applications can hold them.
 * (The pre-1.0 "users" role is not created any more: new users get Viewer.)
 */
export async function seedSystemRoles({
  database,
  logger,
}: {
  database: SafeDatabase<typeof schema>;
  logger: { debug: (msg: string) => void; info: (msg: string) => void };
}): Promise<void> {
  const systemRoles = [
    ...PRESET_ROLES.map((preset) => ({
      id: preset.id as string,
      // The admin role keeps the name existing installs know it by.
      name: preset.id === ADMIN_ROLE_ID ? "Administrators" : preset.title,
      description: preset.id === ADMIN_ROLE_ID ? undefined : preset.description,
    })),
    {
      id: ANONYMOUS_ROLE_ID,
      name: "Anonymous Users",
      description: "Access rules for unauthenticated (anonymous) users",
    },
    {
      id: APPLICATIONS_ROLE_ID,
      name: "Applications",
      description: "Default role for external API applications",
    },
  ];

  logger.debug("🌱 Checking for initial roles...");
  for (const role of systemRoles) {
    const existing = await database
      .select()
      .from(schema.role)
      .where(eq(schema.role.id, role.id));
    if (existing.length > 0) {
      // A preset row must stay a protected built-in whatever it was before.
      if (isPresetRoleId({ roleId: role.id }) && existing[0]?.isSystem !== true) {
        await database
          .update(schema.role)
          .set({ isSystem: true, basePreset: "none" })
          .where(eq(schema.role.id, role.id));
      }
      continue;
    }
    // Pods of an upgrade start at the same moment and all find the role missing.
    await database
      .insert(schema.role)
      .values({
        id: role.id,
        name: role.name,
        description: role.description,
        isSystem: true,
      })
      .onConflictDoNothing();
    logger.info(`   -> Created '${role.id}' role.`);
  }
}

/**
 * Boot-time (and runtime-registration) reconciliation of the access-rule table
 * and the Anonymous role's public defaults.
 *
 * This module is the ONE sanctioned non-store writer of the `role` /
 * `role_access_rule` tables (see the `no-direct-role-membership-writes` lint
 * rule, which exempts this file):
 *
 * - `seedSystemRoles` creates the built-in roles idempotently.
 * - `syncAccessRulesToDb` upserts every registered rule into `access_rule` (the
 *   FK target of raw role grants). With `fullSync` it also removes orphan rules
 *   (no longer registered by any plugin) and grants the public default rules to
 *   the `anonymous` role. The presets (Admin, Viewer, Responder, Editor) hold no
 *   stored rule rows: they are computed live from the capability registry, so a
 *   new plugin's capabilities and rules appear in them with no sync.
 *
 * Cache invalidation: the auth caches are SHARED across pods (see
 * `auth-cache.ts`), so a later pod's boot runs `fullSync` against a cache the
 * running pods already warmed. When a fullSync actually changes a role's grants
 * (an orphan cleanup, or a new public default granted to `anonymous`) it must
 * evict the affected shared entries or those pods keep the stale grant until the
 * TTL. Pass `authCache` so it can; the sync is idempotent, so an unchanged
 * fullSync evicts nothing.
 *
 * RUNTIME mutations of these tables (role edits, user role changes) go through
 * `RoleMembershipStore`, which welds the write to its cache invalidation.
 */
export async function syncAccessRulesToDb({
  database,
  logger,
  accessRules,
  fullSync = false,
  authCache,
  getCapabilities,
}: {
  database: SafeDatabase<typeof schema>;
  logger: { debug: (msg: string) => void };
  accessRules: {
    id: string;
    description?: string;
    isPublic?: boolean;
  }[];
  fullSync?: boolean;
  /**
   * Shared auth cache. Only used on the `fullSync` path to evict `role -> rules`
   * / anonymous entries when the sync actually mutates a role's grants.
   * Optional so boot-time callers without a cache still work.
   */
  authCache?: AuthCache;
  /** The capability registry, to see what the Anonymous role already holds. */
  getCapabilities?: CapabilityRegistryProvider;
}) {
  logger.debug(`🔑 Syncing ${countLabel({ count: accessRules.length, singular: "access rule" })} to database...`);

  for (const rule of accessRules) {
    // One upsert, because several pods sync at the same moment on an upgrade.
    await database
      .insert(schema.accessRule)
      .values({ id: rule.id, description: rule.description })
      .onConflictDoUpdate({
        target: schema.accessRule.id,
        set: { description: rule.description },
      });
  }

  // Only perform orphan cleanup and default sync when doing a full sync
  // (i.e., when we have ALL access rules, not just one plugin's access rules from a hook)
  if (!fullSync) {
    return;
  }

  // Cleanup orphan access rules (no longer registered by any plugin)
  const registeredIds = new Set(accessRules.map((r) => r.id));
  const allDbAccessRules = await database.select().from(schema.accessRule);
  const orphanAccessRules = allDbAccessRules.filter(
    (p) => !registeredIds.has(p.id),
  );

  // An orphan cleanup removes `role_access_rule` rows across ALL roles for the
  // removed rule, so it may have dropped a grant from `anonymous` / a custom
  // role - conservatively treat any orphan removal as a grant change so the
  // shared cache is evicted below.
  const orphansRemoved = orphanAccessRules.length > 0;

  if (orphansRemoved) {
    logger.debug(
      `🧹 Removing ${orphanAccessRules.length} orphan access rule(s)...`,
    );
    for (const orphan of orphanAccessRules) {
      // Delete role_access_rule entries and "admin removed this default"
      // markers first (FKs don't cascade)
      await database
        .delete(schema.roleAccessRule)
        .where(eq(schema.roleAccessRule.accessRuleId, orphan.id));
      await database
        .delete(schema.disabledDefaultAccessRule)
        .where(eq(schema.disabledDefaultAccessRule.accessRuleId, orphan.id));
      await database
        .delete(schema.disabledPublicDefaultAccessRule)
        .where(
          eq(schema.disabledPublicDefaultAccessRule.accessRuleId, orphan.id),
        );
      // Then delete the access rule itself
      await database
        .delete(schema.accessRule)
        .where(eq(schema.accessRule.id, orphan.id));
      logger.debug(`   -> Removed orphan access rule: ${orphan.id}`);
    }
  }

  // Sync public default access rules to anonymous role
  const anonGrantsChanged = await syncPublicDefaultAccessRulesToAnonymousRole({
    database,
    logger,
    accessRules,
    getCapabilities: getCapabilities ?? (() => []),
  });

  // Evict the SHARED auth caches only for what actually changed. An unchanged
  // idempotent fullSync (the common later-pod / redeploy case) evicts nothing.
  if (authCache) {
    if (orphansRemoved) {
      await authCache.invalidateRoleAccessRules();
    }
    if (orphansRemoved || anonGrantsChanged) {
      await authCache.invalidateRoleAccessRules(ANONYMOUS_ROLE_ID);
      await authCache.invalidateAnonymousAccessRules();
    }
  }
}

/**
 * Sync public default access rules (isPublic=true) to the "anonymous" role.
 * Respects admin-disabled defaults stored in disabled_public_default_access_rule
 * table, and skips rules the role already holds through a capability (so a
 * converted role never gets the same grant twice). Returns whether any grant was
 * added (so the caller can evict the shared anonymous-access-rules cache).
 */
async function syncPublicDefaultAccessRulesToAnonymousRole({
  database,
  logger,
  accessRules,
  getCapabilities,
}: {
  database: SafeDatabase<typeof schema>;
  logger: { debug: (msg: string) => void };
  accessRules: { id: string; isPublic?: boolean }[];
  getCapabilities: CapabilityRegistryProvider;
}): Promise<boolean> {
  const publicDefaults = accessRules.filter((r) => r.isPublic);
  logger.debug(
    `🌐 Found ${publicDefaults.length} public default access rules to sync to anonymous role`,
  );
  if (publicDefaults.length === 0) {
    logger.debug(`   -> No public default access rules found, skipping sync`);
    return false;
  }

  // Get already disabled public defaults (admin has removed them)
  const disabledDefaults = await database
    .select()
    .from(schema.disabledPublicDefaultAccessRule);
  const disabledIds = new Set(disabledDefaults.map((d) => d.accessRuleId));

  // What the anonymous role already grants (capabilities and raw rules).
  const heldByRole = await loadEffectiveRoleRules({
    runner: database,
    roleIds: [ANONYMOUS_ROLE_ID],
    registry: getCapabilities(),
  });
  const heldSet = new Set(heldByRole.get(ANONYMOUS_ROLE_ID));

  let changed = false;
  for (const rule of publicDefaults) {
    // Skip if admin has disabled this public default
    if (disabledIds.has(rule.id)) {
      logger.debug(`   -> Skipping disabled public default: ${rule.id}`);
      continue;
    }

    if (!heldSet.has(rule.id)) {
      await database
        .insert(schema.roleAccessRule)
        .values({ roleId: ANONYMOUS_ROLE_ID, accessRuleId: rule.id })
        .onConflictDoUpdate({
          target: [schema.roleAccessRule.roleId, schema.roleAccessRule.accessRuleId],
          set: { superseded: false },
        });
      changed = true;
      logger.debug(
        `   -> Assigned public default access rule ${rule.id} to anonymous role`,
      );
    }
  }
  return changed;
}
