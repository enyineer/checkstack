import { and, eq, inArray } from "drizzle-orm";
import type { ScopedQueryRunner } from "@checkstack/backend-api";
import {
  presetForLevel,
  rulesForCapabilities,
  type CapabilityDefinition,
} from "@checkstack/common";
import {
  ADMIN_ROLE_ID,
  EDITOR_ROLE_ID,
  RESPONDER_ROLE_ID,
  VIEWER_ROLE_ID,
  effectiveRulesForRole,
  RoleBasePresetSchema,
  type RoleBasePreset,
} from "@checkstack/auth-common";
import * as schema from "./schema";

/** Where the capability registry comes from (the plugin manager at runtime). */
export type CapabilityRegistryProvider = () => readonly CapabilityDefinition[];

/** A provider for tests and callers that have no registry (presets come out empty). */
export const EMPTY_CAPABILITY_REGISTRY: CapabilityRegistryProvider = () => [];

const PRESET_LEVEL_BY_ROLE_ID = {
  [VIEWER_ROLE_ID]: "view",
  [RESPONDER_ROLE_ID]: "operate",
  [EDITOR_ROLE_ID]: "edit",
} as const;

function presetLevelOfRole({
  roleId,
}: {
  roleId: string;
}): "view" | "operate" | "edit" | undefined {
  return (PRESET_LEVEL_BY_ROLE_ID as Record<string, "view" | "operate" | "edit" | undefined>)[
    roleId
  ];
}

/** The rule ids of a non-admin preset role (Viewer, Responder, Editor), from the live registry. */
export function presetRoleRules({
  roleId,
  registry,
}: {
  roleId: string;
  registry: readonly CapabilityDefinition[];
}): string[] | undefined {
  const level = presetLevelOfRole({ roleId });
  if (!level) return undefined;
  const { capabilityIds } = presetForLevel({ level, registry });
  return rulesForCapabilities({ ids: capabilityIds, registry });
}

/** A stored custom/anonymous role, as read from the three role tables. */
export interface StoredRole {
  roleId: string;
  basePreset: RoleBasePreset;
  added: string[];
  removed: string[];
  extraRules: string[];
}

/** The effective rule ids of a stored role (capabilities' rules plus extra rules). */
export function effectiveRulesOfStoredRole({
  role,
  registry,
}: {
  role: StoredRole;
  registry: readonly CapabilityDefinition[];
}): string[] {
  return effectiveRulesForRole({
    draft: {
      basePreset: role.basePreset,
      added: role.added,
      removed: role.removed,
    },
    extraRules: role.extraRules,
    registry,
  });
}

function parseBasePreset({ value }: { value: string }): RoleBasePreset {
  const parsed = RoleBasePresetSchema.safeParse(value);
  return parsed.success ? parsed.data : "none";
}

/** A `role` row with its base preset. */
export interface RoleRow {
  id: string;
  basePreset: string;
}

/** Read the capability grants and raw rules of the given roles (two parallel queries). */
export async function loadRoleGrantRows({
  runner,
  roleIds,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  roleIds: readonly string[];
}): Promise<{
  capabilities: { roleId: string; capabilityId: string; effect: string }[];
  rules: { roleId: string; accessRuleId: string }[];
}> {
  const ids = [...roleIds];
  const [capabilities, rules] = await Promise.all([
    runner
      .select({
        roleId: schema.roleCapability.roleId,
        capabilityId: schema.roleCapability.capabilityId,
        effect: schema.roleCapability.effect,
      })
      .from(schema.roleCapability)
      .where(inArray(schema.roleCapability.roleId, ids)),
    // The join to access_rule drops raw grants whose rule row is gone (its plugin
    // is being uninstalled). Rules of a plugin that is only not loaded stay.
    runner
      .select({
        roleId: schema.roleAccessRule.roleId,
        accessRuleId: schema.roleAccessRule.accessRuleId,
      })
      .from(schema.roleAccessRule)
      .innerJoin(
        schema.accessRule,
        eq(schema.accessRule.id, schema.roleAccessRule.accessRuleId),
      )
      .where(
        and(
          inArray(schema.roleAccessRule.roleId, ids),
          eq(schema.roleAccessRule.superseded, false),
        ),
      ),
  ]);
  return { capabilities, rules };
}

/** Assemble stored roles from the three tables' rows (pure). */
export function assembleStoredRoles({
  roles,
  capabilities,
  rules,
}: {
  roles: readonly RoleRow[];
  capabilities: readonly { roleId: string; capabilityId: string; effect: string }[];
  rules: readonly { roleId: string; accessRuleId: string }[];
}): Map<string, StoredRole> {
  const stored = new Map<string, StoredRole>();
  for (const role of roles) {
    stored.set(role.id, {
      roleId: role.id,
      basePreset: parseBasePreset({ value: role.basePreset }),
      added: [],
      removed: [],
      extraRules: [],
    });
  }
  for (const row of capabilities) {
    const entry = stored.get(row.roleId);
    if (!entry) continue;
    (row.effect === "remove" ? entry.removed : entry.added).push(row.capabilityId);
  }
  for (const row of rules) {
    stored.get(row.roleId)?.extraRules.push(row.accessRuleId);
  }
  return stored;
}

/**
 * Read the stored definition (base preset, capability grants, extra rules) of
 * the given NON-preset roles in three set-based queries.
 */
export async function loadStoredRoles({
  runner,
  roleIds,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  roleIds: readonly string[];
}): Promise<Map<string, StoredRole>> {
  if (roleIds.length === 0) return new Map();
  // Start the role read first (a settled-in-order, parallel read: role row, then
  // capability grants, then raw rules).
  const rolesRead = Promise.resolve(
    runner
      .select({ id: schema.role.id, basePreset: schema.role.basePreset })
      .from(schema.role)
      .where(inArray(schema.role.id, [...roleIds])),
  );
  const grantsRead = loadRoleGrantRows({ runner, roleIds });
  const [roles, grants] = await Promise.all([rolesRead, grantsRead]);
  return assembleStoredRoles({ roles, ...grants });
}

/**
 * The effective rule ids of each given role, computed from the capability
 * registry and the stored role tables. Preset roles are computed live from the
 * registry (a new plugin's capabilities appear in them automatically); the admin
 * role is the wildcard `*`. A role with no row maps to no rules.
 */
export async function loadEffectiveRoleRules({
  runner,
  roleIds,
  registry,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  roleIds: readonly string[];
  registry: readonly CapabilityDefinition[];
}): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  const stored: string[] = [];
  for (const roleId of roleIds) {
    if (roleId === ADMIN_ROLE_ID) {
      result.set(roleId, ["*"]);
      continue;
    }
    const preset = presetRoleRules({ roleId, registry });
    if (preset) {
      result.set(roleId, preset);
      continue;
    }
    stored.push(roleId);
  }
  const storedRoles = await loadStoredRoles({ runner, roleIds: stored });
  for (const roleId of stored) {
    const role = storedRoles.get(roleId);
    result.set(
      roleId,
      role ? effectiveRulesOfStoredRole({ role, registry }) : [],
    );
  }
  return result;
}
