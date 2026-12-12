import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { countLabel, type CapabilityDefinition } from "@checkstack/common";
import * as schema from "./schema";
import type { RoleMembershipStore } from "./role-membership-store";
import {
  planRoleConversion,
  ROLE_MODEL_CONVERSION_KEY,
  ROLE_MODEL_CONVERSION_LOCK_KEY,
  type RoleConversionInput,
  type RoleConversionPlan,
} from "./role-conversion";
import { presetRoleRules } from "./role-rules";
import { VIEWER_ROLE_ID } from "./role-ids";
import { LEGACY_DEFAULT_RULE_IDS } from "./legacy-default-rules";

/** The registry facts the conversion needs, read once at boot. */
export interface ConversionRegistry {
  capabilities: readonly CapabilityDefinition[];
  /** Every registered access rule. */
  accessRules: readonly { id: string; anonymousUsable?: boolean }[];
}

/** Read the stored roles and the registry facts into the conversion's pure input. */
export async function readRoleConversionInput({
  runner,
  registry,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  registry: ConversionRegistry;
}): Promise<RoleConversionInput> {
  // Sequential: this runs on a single transaction connection.
  const roles = await runner.select().from(schema.role);
  const roleRules = await runner.select().from(schema.roleAccessRule);
  const disabledDefaults = await runner
    .select()
    .from(schema.disabledDefaultAccessRule);
  return {
    roles: roles.map((role) => ({
      id: role.id,
      name: role.name,
      isSystem: role.isSystem ?? false,
      rules: roleRules
        .filter((row) => row.roleId === role.id)
        .map((row) => row.accessRuleId),
    })),
    disabledDefaultRuleIds: disabledDefaults.map((row) => row.accessRuleId),
    // The old Users role's defaults, frozen (the per-rule flag no longer exists).
    defaultRuleIds: LEGACY_DEFAULT_RULE_IDS.filter((id) =>
      registry.accessRules.some((rule) => rule.id === id),
    ),
    viewerRuleIds:
      presetRoleRules({ roleId: VIEWER_ROLE_ID, registry: registry.capabilities }) ?? [],
    anonymousUsableRuleIds: registry.accessRules
      .filter((rule) => rule.anonymousUsable)
      .map((rule) => rule.id),
    registeredRuleIds: registry.accessRules.map((rule) => rule.id),
    registry: registry.capabilities,
  };
}

/**
 * Convert the pre-1.0 role data to the capability model, once per database.
 *
 * Runs at boot in the auth plugin's `afterPluginsReady` (the in-code capability
 * registry is complete then), BEFORE the orphan-rule cleanup. Idempotent and
 * safe with several pods booting at once: the store serializes pods behind an
 * advisory lock and a durable marker, so exactly one converts. Returns the
 * applied plan, or `undefined` when it had already run.
 */
export async function runRoleModelConversion({
  store,
  registry,
  logger,
}: {
  store: RoleMembershipStore;
  registry: ConversionRegistry;
  logger: { info: (message: string) => void; debug: (message: string) => void };
}): Promise<RoleConversionPlan | undefined> {
  const plan = await store.convertRolesOnce({
    markerKey: ROLE_MODEL_CONVERSION_KEY,
    lockKey: ROLE_MODEL_CONVERSION_LOCK_KEY,
    buildPlan: async (runner) =>
      planRoleConversion(await readRoleConversionInput({ runner, registry })),
  });
  if (plan) {
    logger.info(
      `Converted roles to the capability model (${countLabel({ count: plan.conversions.length, singular: "role" })}).`,
    );
    for (const line of plan.report) logger.info(`  ${line}`);
  } else {
    logger.debug("Role model conversion already applied.");
  }
  return plan;
}
