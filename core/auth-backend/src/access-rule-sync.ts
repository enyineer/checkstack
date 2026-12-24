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
 * (The pre-1.0 "users" role is not created anymore: new users get Viewer.)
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
      description: "What visitors who are not signed in can see",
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
 *   (no longer registered by any plugin). Until an administrator chooses what
 *   visitors see, it grants the public default rules to the `anonymous` role
 *   (see `grantPublicDefaults`). The presets (Admin, Viewer, Responder, Editor) hold no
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
   * Shared auth cache, to evict `role -> rules` / anonymous entries when the
   * sync actually mutates a role's grants.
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

  // Orphans are only known when we have ALL access rules, not just those of one
  // plugin from a hook. The public defaults of a plugin installed at runtime
  // open right away, so what the Visitors page says does not change at a restart.
  if (!fullSync) {
    const granted = await grantPublicDefaults({
      database,
      logger,
      accessRules,
      getCapabilities: getCapabilities ?? (() => []),
    });
    if (granted && authCache) {
      await authCache.invalidateRoleAccessRules(ANONYMOUS_ROLE_ID);
      await authCache.invalidateAnonymousAccessRules();
    }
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

  const anonGrantsChanged = await grantPublicDefaults({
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
 * Open the public defaults (`isPublic` rules) to visitors, until an
 * administrator has chosen what visitors see. That choice is complete: neither
 * a later start nor a plugin installed afterwards adds anything to it. Rules the
 * role already holds through a capability are left alone. Returns whether a
 * grant was added (so the caller can evict the shared caches).
 */
async function grantPublicDefaults({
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
  const publicDefaults = accessRules.filter((rule) => rule.isPublic);
  if (publicDefaults.length === 0) return false;

  return database.transaction(async (tx) => {
    // Locked, so an administrator who saves "Nothing" at this moment wins.
    const [visitors] = await tx
      .select({ accessChosenAt: schema.role.accessChosenAt })
      .from(schema.role)
      .where(eq(schema.role.id, ANONYMOUS_ROLE_ID))
      .for("update");
    // A pod of an older release records a choice only as a removed default.
    const [removedDefault] = await tx
      .select({ id: schema.disabledPublicDefaultAccessRule.accessRuleId })
      .from(schema.disabledPublicDefaultAccessRule)
      .limit(1);
    if (!visitors || visitors.accessChosenAt || removedDefault) {
      logger.debug("🌐 An administrator chose what visitors see, no public defaults are added");
      return false;
    }

    const rulesByRole = await loadEffectiveRoleRules({
      runner: tx,
      roleIds: [ANONYMOUS_ROLE_ID],
      registry: getCapabilities(),
    });
    const held = new Set(rulesByRole.get(ANONYMOUS_ROLE_ID));
    const missing = publicDefaults.filter((rule) => !held.has(rule.id));
    if (missing.length === 0) return false;
    await tx
      .insert(schema.roleAccessRule)
      .values(
        missing.map((rule) => ({ roleId: ANONYMOUS_ROLE_ID, accessRuleId: rule.id })),
      )
      .onConflictDoUpdate({
        target: [schema.roleAccessRule.roleId, schema.roleAccessRule.accessRuleId],
        set: { superseded: false },
      });
    logger.debug(
      `🌐 Opened to visitors by default: ${missing.map((rule) => rule.id).join(", ")}`,
    );
    return true;
  });
}
