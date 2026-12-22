import {
  isRuleGranted,
  resolveCapabilityClosure,
  rulesForCapabilities,
  countLabel,
  type CapabilityDefinition,
} from "@checkstack/common";
import {
  ADMIN_ROLE_ID,
  ANONYMOUS_ROLE_ID,
  LEGACY_USERS_ROLE_ID,
  isPresetRoleId,
} from "./role-ids";

// =============================================================================
// ONE-TIME CONVERSION OF PRE-1.0 ROLES TO THE CAPABILITY MODEL
//
// Pure planning, no I/O. `runRoleModelConversion` (role-conversion-runner.ts)
// reads the tables, calls `planRoleConversion`, and applies the plan under an
// advisory lock. The conversion is EXACT: for every role,
//
//   implied(rules of the capabilities it now holds + its leftover raw rules)
//     ==  implied(the rules it held before)
//
// where `implied` is the closure under "a higher level of the same noun implies
// the lower" (`isRuleGranted`). A capability moves to the role only when the
// role already held EVERY rule of the capability and of everything it requires,
// so nobody gains access; leftover rules stay as raw "extra" rules, so nobody
// loses any.
// =============================================================================

/** Result of expressing a rule set as capabilities. */
export interface RuleCover {
  /** The minimal set of capability ids that, closed over `requires`, the rules fully cover. */
  capabilityIds: string[];
  /** Rules the capabilities do not provide; kept as raw extra rules. */
  leftoverRules: string[];
}

/**
 * Express a set of rule ids as capabilities plus leftover rules, without
 * changing what they grant.
 *
 * A capability qualifies when it owns at least one rule and every rule of its
 * closure (itself plus everything it requires) is granted by `rules` (using the
 * level implication). Of the qualifying capabilities only a minimal basis is
 * kept: one that another qualifying capability already requires is implied by it.
 */
export function coverRulesWithCapabilities({
  rules,
  registry,
  publicSafeOnly = false,
}: {
  rules: readonly string[];
  registry: readonly CapabilityDefinition[];
  /** Only consider capabilities guests may hold (for the Anonymous role). */
  publicSafeOnly?: boolean;
}): RuleCover {
  const qualifying: CapabilityDefinition[] = [];
  for (const capability of registry) {
    if (capability.ruleIds.length === 0) continue;
    const { capabilities } = resolveCapabilityClosure({
      ids: [capability.id],
      registry,
    });
    if (publicSafeOnly && capabilities.some((c) => !c.publicSafe)) continue;
    const closureRules = rulesForCapabilities({ ids: [capability.id], registry });
    if (closureRules.every((rule) => isRuleGranted({ granted: rules, rule }))) {
      qualifying.push(capability);
    }
  }

  const qualifyingIds = new Set(qualifying.map((c) => c.id));
  const impliedByOther = new Set<string>();
  for (const capability of qualifying) {
    const { capabilities } = resolveCapabilityClosure({
      ids: [capability.id],
      registry,
    });
    for (const required of capabilities) {
      if (required.id !== capability.id && qualifyingIds.has(required.id)) {
        impliedByOther.add(required.id);
      }
    }
  }
  const capabilityIds = qualifying
    .map((capability) => capability.id)
    .filter((id) => !impliedByOther.has(id))
    .toSorted();

  const provided = rulesForCapabilities({ ids: capabilityIds, registry });
  const leftoverRules = [...new Set(rules)]
    .filter((rule) => !isRuleGranted({ granted: provided, rule }))
    .toSorted();
  return { capabilityIds, leftoverRules };
}

/** The rule ids a role granted before conversion, as stored. */
export interface ConversionRoleInput {
  id: string;
  name: string;
  isSystem: boolean;
  /** Raw `role_access_rule` rows, after the rule-id rename migration. */
  rules: string[];
}

export interface RoleConversionInput {
  roles: ConversionRoleInput[];
  /** `disabled_default_access_rule`: defaults an admin removed from the old Users role. */
  disabledDefaultRuleIds: string[];
  /** The defaults of the old Users role (`LEGACY_DEFAULT_RULE_IDS`), registered or not. */
  defaultRuleIds: string[];
  /** The rules the Viewer preset grants on this instance (computed from the registry). */
  viewerRuleIds: string[];
  /** Registered rules a public endpoint actually uses (usable by guests). */
  anonymousUsableRuleIds: string[];
  /** Every registered rule id. */
  registeredRuleIds: string[];
  registry: readonly CapabilityDefinition[];
}

/** What to write for one converted role. */
export interface RoleConversion {
  roleId: string;
  capabilityIds: string[];
  extraRules: string[];
  /** Anonymous only: inert rules (no public endpoint uses them) that are dropped. */
  droppedInertRules: string[];
}

export type UsersRoleAction =
  /** No old "Users" role (new install, or already converted). */
  | { kind: "absent" }
  /** Uncustomized: members move to Viewer and the role is removed. */
  | { kind: "replace-with-viewer" }
  /** Customized: kept as a custom role with exactly its access. */
  | { kind: "keep-as-custom"; reason: string };

export interface RoleConversionPlan {
  conversions: RoleConversion[];
  usersRole: UsersRoleAction;
  /** The admin preset is `*`; its stored per-rule rows are removed. */
  clearAdminRules: boolean;
  /** Human-readable lines for the boot log. */
  report: string[];
}

/**
 * Decide whether the old "Users" role was customized. It is NOT customized when
 * it grants nothing beyond what the Viewer preset (or a registered default rule)
 * already grants AND no admin ever disabled a default that is still registered:
 * moving its members to Viewer then only adds view access. Anything else (an
 * extra rule, or a default an admin removed) is access an admin chose, so the
 * role is kept exactly.
 */
export function isUsersRoleUncustomized({
  usersRules,
  defaultRuleIds,
  registeredRuleIds,
  viewerRuleIds,
  disabledDefaultRuleIds,
}: {
  usersRules: readonly string[];
  defaultRuleIds: readonly string[];
  /**
   * The rules this release still has. A default whose feature is gone (saved
   * catalog views) is still a default the role held, so it never counts as a
   * customization; having removed it is no choice worth keeping either.
   */
  registeredRuleIds: readonly string[];
  viewerRuleIds: readonly string[];
  disabledDefaultRuleIds: readonly string[];
}): { uncustomized: boolean; reason: string } {
  const allowed = [...new Set([...defaultRuleIds, ...viewerRuleIds])];
  const extras = usersRules.filter(
    (rule) => !isRuleGranted({ granted: allowed, rule }),
  );
  if (extras.length > 0) {
    return {
      uncustomized: false,
      reason: `holds rules beyond the Viewer preset (${extras.toSorted().join(", ")})`,
    };
  }
  const defaults = new Set(
    defaultRuleIds.filter((rule) => registeredRuleIds.includes(rule)),
  );
  const removedDefaults = disabledDefaultRuleIds.filter((rule) => defaults.has(rule));
  if (removedDefaults.length > 0) {
    return {
      uncustomized: false,
      reason: `an admin removed defaults (${removedDefaults.toSorted().join(", ")})`,
    };
  }
  return { uncustomized: true, reason: "grants nothing beyond the Viewer preset" };
}

/** Plan the whole conversion. Pure. */
export function planRoleConversion(input: RoleConversionInput): RoleConversionPlan {
  const report: string[] = [];
  const conversions: RoleConversion[] = [];
  const usable = new Set(input.anonymousUsableRuleIds);
  const registered = new Set(input.registeredRuleIds);

  let usersRole: UsersRoleAction = { kind: "absent" };
  const usersInput = input.roles.find((role) => role.id === LEGACY_USERS_ROLE_ID);
  if (usersInput) {
    const verdict = isUsersRoleUncustomized({
      usersRules: usersInput.rules,
      defaultRuleIds: input.defaultRuleIds,
      registeredRuleIds: input.registeredRuleIds,
      viewerRuleIds: input.viewerRuleIds,
      disabledDefaultRuleIds: input.disabledDefaultRuleIds,
    });
    if (verdict.uncustomized) {
      usersRole = { kind: "replace-with-viewer" };
      report.push(
        `Role "users" ${verdict.reason}: its members move to Viewer and the role is removed.`,
      );
    } else {
      usersRole = { kind: "keep-as-custom", reason: verdict.reason };
      report.push(
        `Role "users" is customized (${verdict.reason}): kept as the custom role "Users" with exactly its access; new users get Viewer.`,
      );
    }
  }

  for (const role of input.roles) {
    if (role.id === ADMIN_ROLE_ID || isPresetRoleId({ roleId: role.id })) continue;
    if (role.id === LEGACY_USERS_ROLE_ID && usersRole.kind === "replace-with-viewer") {
      continue;
    }
    if (role.id === ANONYMOUS_ROLE_ID) {
      const cover = coverRulesWithCapabilities({
        rules: role.rules,
        registry: input.registry,
        publicSafeOnly: true,
      });
      const droppedInertRules = cover.leftoverRules.filter(
        (rule) => registered.has(rule) && !usable.has(rule),
      );
      const extraRules = cover.leftoverRules.filter(
        (rule) => !droppedInertRules.includes(rule),
      );
      conversions.push({
        roleId: role.id,
        capabilityIds: cover.capabilityIds,
        extraRules,
        droppedInertRules,
      });
      report.push(
        `Role "anonymous": ${countLabel({ count: cover.capabilityIds.length, singular: "capability", plural: "capabilities" })}, ${countLabel({ count: extraRules.length, singular: "extra rule" })}` +
          (droppedInertRules.length > 0
            ? `, dropped ${droppedInertRules.length} inert rules no public endpoint uses (${droppedInertRules.join(", ")})`
            : "") +
          ".",
      );
      continue;
    }
    const cover = coverRulesWithCapabilities({
      rules: role.rules,
      registry: input.registry,
    });
    conversions.push({
      roleId: role.id,
      capabilityIds: cover.capabilityIds,
      extraRules: cover.leftoverRules,
      droppedInertRules: [],
    });
    report.push(
      `Role "${role.id}": ${countLabel({ count: cover.capabilityIds.length, singular: "capability", plural: "capabilities" })}, ${countLabel({ count: cover.leftoverRules.length, singular: "extra rule" })}.`,
    );
  }

  return {
    conversions,
    usersRole,
    clearAdminRules: input.roles.some((role) => role.id === ADMIN_ROLE_ID),
    report,
  };
}

/** Marker key of this conversion in `access_model_migration`. */
export const ROLE_MODEL_CONVERSION_KEY = "roles-to-capabilities-1.0";

/** Marker key of the repair of an untouched Users role the release candidates kept. */
export const USERS_ROLE_REPAIR_KEY = "users-role-untouched-1.0";

/** Fixed advisory-lock key scoped to this conversion (arbitrary constant). */
export const ROLE_MODEL_CONVERSION_LOCK_KEY = 4_242_117;

