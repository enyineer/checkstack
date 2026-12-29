import { z } from "zod";
import {
  isRuleGranted,
  presetForLevel,
  resolveCapabilityClosure,
  rulesForCapabilities,
  type CapabilityDefinition,
  type CapabilityLevel,
  type CapabilityRegistry,
} from "@checkstack/common";
import { ANONYMOUS_ROLE_ID, isPresetRoleId } from "./role-ids";

// =============================================================================
// ROLE MODEL (pure: one definition for the backend, the UI and AI agents)
//
// A role holds CAPABILITIES (plus optional raw "extra rules" kept for
// exactness). A custom role is a base preset plus added capabilities minus
// removed capabilities; the effective capabilities are that selection closed
// over `requires`. Everything here is a pure function of the capability
// registry, so every pod and every client computes the same answer.
// =============================================================================

/** The preset a custom role starts from (`none` = start empty). */
export const ROLE_BASE_PRESETS = ["none", "viewer", "responder", "editor"] as const;
export type RoleBasePreset = (typeof ROLE_BASE_PRESETS)[number];
export const RoleBasePresetSchema = z.enum(ROLE_BASE_PRESETS);

/** `preset`: built-in and read-only. `anonymous`: the guest role. `custom`: everything else. */
export const ROLE_KINDS = ["preset", "custom", "anonymous"] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];
export const RoleKindSchema = z.enum(ROLE_KINDS);

const BASE_PRESET_LEVEL: Record<Exclude<RoleBasePreset, "none">, CapabilityLevel> = {
  viewer: "view",
  responder: "operate",
  editor: "edit",
};

function listOf({ registry }: { registry: CapabilityRegistry }): readonly CapabilityDefinition[] {
  return registry instanceof Map
    ? [...registry.values()]
    : (registry as readonly CapabilityDefinition[]);
}

/** The kind of a role, from its id. */
export function roleKindOf({ roleId }: { roleId: string }): RoleKind {
  if (roleId === ANONYMOUS_ROLE_ID) return "anonymous";
  return isPresetRoleId({ roleId }) ? "preset" : "custom";
}

/** The capability level a base preset covers, or undefined for `none`. */
export function levelOfBasePreset({
  basePreset,
}: {
  basePreset: RoleBasePreset;
}): CapabilityLevel | undefined {
  return basePreset === "none" ? undefined : BASE_PRESET_LEVEL[basePreset];
}

/** The capability ids (closure included) of a base preset. */
export function basePresetCapabilityIds({
  basePreset,
  registry,
}: {
  basePreset: RoleBasePreset;
  registry: CapabilityRegistry;
}): string[] {
  const level = levelOfBasePreset({ basePreset });
  if (!level) return [];
  return presetForLevel({ level, registry }).capabilityIds;
}

/** The capability part of a role definition. */
export interface RoleCapabilityDraft {
  basePreset: RoleBasePreset;
  /** Capabilities granted on top of the base preset. */
  added: readonly string[];
  /** Capabilities taken away from the base preset. */
  removed: readonly string[];
}

export interface ResolvedRoleCapabilities {
  /** Capabilities of the base preset (closure included). */
  baseCapabilityIds: string[];
  /** `(base + added) - removed`, before closing over `requires`. */
  selectedCapabilityIds: string[];
  /** The selection closed over `requires`: what the role really holds. */
  effectiveCapabilityIds: string[];
  /** Removed capabilities that are still held because a kept one requires them. */
  forcedByRequires: { capabilityId: string; requiredBy: string[] }[];
  /** Ids not in the registry (ignored). */
  unknownIds: string[];
}

/**
 * Resolve a capability draft: preset(base) + added - removed, then closure. A
 * removed capability that a kept capability requires stays in the result and is
 * reported in `forcedByRequires`.
 */
export function resolveRoleCapabilities({
  draft,
  registry,
}: {
  draft: RoleCapabilityDraft;
  registry: CapabilityRegistry;
}): ResolvedRoleCapabilities {
  const baseCapabilityIds = basePresetCapabilityIds({
    basePreset: draft.basePreset,
    registry,
  });
  const removed = new Set(draft.removed);
  const selected = [...new Set([...baseCapabilityIds, ...draft.added])]
    .filter((id) => !removed.has(id))
    .toSorted();
  const { capabilities, unknown } = resolveCapabilityClosure({
    ids: selected,
    registry,
  });
  const effective = capabilities.map((capability) => capability.id).toSorted();
  const effectiveSet = new Set(effective);

  const forcedByRequires: ResolvedRoleCapabilities["forcedByRequires"] = [];
  for (const removedId of [...removed].toSorted()) {
    if (!effectiveSet.has(removedId)) continue;
    const requiredBy = selected.filter((keptId) => {
      if (keptId === removedId) return false;
      const closure = resolveCapabilityClosure({ ids: [keptId], registry });
      return closure.capabilities.some((c) => c.id === removedId);
    });
    if (requiredBy.length > 0) {
      forcedByRequires.push({ capabilityId: removedId, requiredBy });
    }
  }
  return {
    baseCapabilityIds,
    selectedCapabilityIds: selected,
    effectiveCapabilityIds: effective,
    forcedByRequires,
    unknownIds: unknown,
  };
}

/**
 * The effective rule ids a role grants: the rules of its effective capabilities
 * plus its raw extra rules. Sorted, de-duplicated. (The admin preset is the
 * wildcard `*` and is handled by the caller.)
 */
export function effectiveRulesForRole({
  draft,
  extraRules,
  registry,
}: {
  draft: RoleCapabilityDraft;
  extraRules: readonly string[];
  registry: CapabilityRegistry;
}): string[] {
  const { selectedCapabilityIds } = resolveRoleCapabilities({ draft, registry });
  const fromCapabilities = rulesForCapabilities({
    ids: selectedCapabilityIds,
    registry,
  });
  return [...new Set([...fromCapabilities, ...extraRules])].toSorted();
}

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
  registry: CapabilityRegistry;
  /** Only consider capabilities guests may hold (for the Anonymous role). */
  publicSafeOnly?: boolean;
}): RuleCover {
  const qualifying: CapabilityDefinition[] = [];
  for (const capability of listOf({ registry })) {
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

/** What a set of rules opens, in the words administrators grant. */
export interface RuleAccess {
  /** Capabilities of which every own rule is granted, whatever else they require. */
  capabilityIds: string[];
  /** Granted rules that none of these capabilities stands for. */
  otherRules: string[];
}

/**
 * Say what `rules` really open. Unlike {@link coverRulesWithCapabilities} this
 * describes, it does not grant: "View public dashboards" is open as soon as its
 * own rule is held, also when the systems it is normally granted with are not.
 */
export function describeRuleAccess({
  rules,
  registry,
}: {
  rules: readonly string[];
  registry: CapabilityRegistry;
}): RuleAccess {
  const held = listOf({ registry }).filter(
    (capability) =>
      capability.ruleIds.length > 0 &&
      capability.ruleIds.every((rule) => isRuleGranted({ granted: rules, rule })),
  );
  const named = held.flatMap((capability) => [...capability.ruleIds]);
  return {
    capabilityIds: held.map((capability) => capability.id).toSorted(),
    otherRules: [...new Set(rules)]
      .filter((rule) => !isRuleGranted({ granted: named, rule }))
      .toSorted(),
  };
}

/** Whether two rule sets grant the same (a higher level includes the lower). */
export function grantSameAccess({
  a,
  b,
}: {
  a: readonly string[];
  b: readonly string[];
}): boolean {
  return (
    a.every((rule) => isRuleGranted({ granted: b, rule })) &&
    b.every((rule) => isRuleGranted({ granted: a, rule }))
  );
}

// =============================================================================
// VALIDATION
// =============================================================================

/** A role as a client or an agent drafts it. */
export interface RoleDraft extends RoleCapabilityDraft {
  kind: Exclude<RoleKind, "preset">;
  /** Raw rule ids kept next to the capabilities (Advanced). */
  extraRules: readonly string[];
}

export type RoleDraftIssueCode =
  | "unknown-capability"
  | "unknown-rule"
  | "capability-added-and-removed"
  | "removed-but-required"
  | "not-public-safe"
  | "anonymous-base-preset"
  | "inert-public-rule"
  /** Produced by the backend, not the pure validator: */
  | "read-only-role"
  | "unknown-role";

/** One problem in a role draft, with where it is and how to fix it. */
export interface RoleDraftIssue {
  code: RoleDraftIssueCode;
  /** Path inside the draft, e.g. `addedCapabilities.2`. */
  path: string;
  message: string;
  fix: string;
}

/**
 * Validate a role draft against the live registry and return EVERY issue at
 * once (never stops at the first), each with a path and a fix.
 *
 * - `knownRuleIds`: every rule id registered on this instance.
 * - `inertPublicRuleIds`: for the Anonymous role, rules NO public endpoint uses
 *   (granting them has no effect).
 * - `existingExtraRules` / `existingCapabilities`: what the role already stores.
 *   Only NEW additions are reported: a role keeps the grants of a plugin that is
 *   not loaded, so they must not block every other change to it.
 */
export function validateRoleDraft({
  draft,
  registry,
  knownRuleIds,
  anonymousUsableRuleIds,
  existingExtraRules = [],
  existingCapabilities = { added: [], removed: [] },
}: {
  draft: RoleDraft;
  registry: CapabilityRegistry;
  knownRuleIds: ReadonlySet<string>;
  anonymousUsableRuleIds?: ReadonlySet<string>;
  existingExtraRules?: readonly string[];
  existingCapabilities?: Readonly<Record<"added" | "removed", readonly string[]>>;
}): RoleDraftIssue[] {
  const issues: RoleDraftIssue[] = [];
  const known = new Map<string, CapabilityDefinition>();
  const list = listOf({ registry });
  for (const capability of list) known.set(capability.id, capability);

  const removed = new Set(draft.removed);
  for (const [index, id] of draft.added.entries()) {
    const path = `addedCapabilities.${index}`;
    const capability = known.get(id);
    if (!capability) {
      if (existingCapabilities.added.includes(id)) continue;
      issues.push({
        code: "unknown-capability",
        path,
        message: `There is no permission "${id}" here.`,
        fix: "Pick an id from auth.getCapabilities.",
      });
      continue;
    }
    if (removed.has(id)) {
      issues.push({
        code: "capability-added-and-removed",
        path,
        message: `The permission "${id}" is both added and taken away.`,
        fix: "Remove it from either addedCapabilities or removedCapabilities.",
      });
    }
    if (draft.kind === "anonymous" && !capability.publicSafe) {
      issues.push({
        code: "not-public-safe",
        path,
        message: `"${capability.title}" (${id}) is not safe for visitors who are not signed in.`,
        fix: "Only capabilities marked publicSafe in auth.getCapabilities may be granted to guests; or apply a guest preset.",
      });
    }
  }
  for (const [index, id] of draft.removed.entries()) {
    if (!known.has(id) && !existingCapabilities.removed.includes(id)) {
      issues.push({
        code: "unknown-capability",
        path: `removedCapabilities.${index}`,
        message: `There is no permission "${id}" here.`,
        fix: "Pick an id from auth.getCapabilities.",
      });
    }
  }

  if (draft.kind === "anonymous" && draft.basePreset !== "none") {
    issues.push({
      code: "anonymous-base-preset",
      path: "basePreset",
      message:
        "Visitors who are not signed in cannot start from a built-in role: it allows more than they may have.",
      fix: 'Use basePreset "none" and add public-safe capabilities (or apply a guest preset).',
    });
  }

  for (const [index, ruleId] of draft.extraRules.entries()) {
    if (existingExtraRules.includes(ruleId)) continue;
    const path = `extraRules.${index}`;
    if (!knownRuleIds.has(ruleId)) {
      issues.push({
        code: "unknown-rule",
        path,
        message: `There is no detailed permission "${ruleId}" here.`,
        fix: "Pick an id from auth.getAccessRules, or grant a capability instead.",
      });
      continue;
    }
    if (
      draft.kind === "anonymous" &&
      anonymousUsableRuleIds &&
      !anonymousUsableRuleIds.has(ruleId)
    ) {
      issues.push({
        code: "inert-public-rule",
        path,
        message: `The detailed permission "${ruleId}" does nothing for visitors who are not signed in.`,
        fix: "Remove the rule, or grant a public-safe capability instead.",
      });
    }
  }

  // Closure problems only make sense once the ids are known.
  const resolved = resolveRoleCapabilities({
    draft: {
      basePreset: draft.basePreset,
      added: draft.added.filter((id) => known.has(id)),
      removed: draft.removed.filter((id) => known.has(id)),
    },
    registry,
  });
  for (const forced of resolved.forcedByRequires) {
    const index = draft.removed.indexOf(forced.capabilityId);
    issues.push({
      code: "removed-but-required",
      path: `removedCapabilities.${index}`,
      message: `The permission "${forced.capabilityId}" cannot be taken away, because ${forced.requiredBy.join(", ")} needs it.`,
      fix: `Also remove ${forced.requiredBy.join(", ")}, or keep "${forced.capabilityId}".`,
    });
  }

  if (draft.kind === "anonymous") {
    for (const id of resolved.effectiveCapabilityIds) {
      const capability = known.get(id);
      if (capability && !capability.publicSafe && !draft.added.includes(id)) {
        issues.push({
          code: "not-public-safe",
          path: "addedCapabilities",
          message: `"${capability.title}" (${id}) is needed by another permission but is not safe for visitors who are not signed in.`,
          fix: "Drop the capability that requires it; guests may only hold public-safe capabilities.",
        });
      }
    }
  }
  return issues;
}

/**
 * Normalize a draft for storage: `added` limited to what the base preset does
 * not already contain, `removed` limited to what it does, both sorted and
 * de-duplicated. An id the registry does not know stays: it may belong to a
 * plugin that is not loaded right now, and {@link validateRoleDraft} refuses new
 * ones.
 */
export function normalizeRoleCapabilityDraft({
  draft,
  registry,
}: {
  draft: RoleCapabilityDraft;
  registry: CapabilityRegistry;
}): RoleCapabilityDraft {
  const list = listOf({ registry });
  const knownIds = new Set(list.map((capability) => capability.id));
  const base = new Set(basePresetCapabilityIds({ basePreset: draft.basePreset, registry }));
  const added = [...new Set(draft.added)]
    .filter((id) => !base.has(id))
    .toSorted();
  const removed = [...new Set(draft.removed)]
    .filter((id) => !knownIds.has(id) || base.has(id))
    .toSorted();
  return { basePreset: draft.basePreset, added, removed };
}

// =============================================================================
// DIFF
// =============================================================================

export interface RoleChangeDiff {
  gainedCapabilities: string[];
  lostCapabilities: string[];
  gainedRules: string[];
  lostRules: string[];
  /** Gained capabilities of the `admin` level: grant these deliberately. */
  adminLevelGained: string[];
}

function setDiff(next: readonly string[], prev: readonly string[]): string[] {
  const prevSet = new Set(prev);
  return next.filter((id) => !prevSet.has(id)).toSorted();
}

/** What a role change gains and loses (capabilities including `requires`, and rules). */
export function diffRoleAccess({
  before,
  after,
  registry,
}: {
  before: { effectiveCapabilityIds: readonly string[]; rules: readonly string[] };
  after: { effectiveCapabilityIds: readonly string[]; rules: readonly string[] };
  registry: CapabilityRegistry;
}): RoleChangeDiff {
  const list = listOf({ registry });
  const levelOf = new Map(list.map((capability) => [capability.id, capability.level] as const));
  const gainedCapabilities = setDiff(after.effectiveCapabilityIds, before.effectiveCapabilityIds);
  return {
    gainedCapabilities,
    lostCapabilities: setDiff(before.effectiveCapabilityIds, after.effectiveCapabilityIds),
    gainedRules: setDiff(after.rules, before.rules),
    lostRules: setDiff(before.rules, after.rules),
    adminLevelGained: gainedCapabilities.filter(
      (id) => (levelOf.get(id) ?? "view") === "admin",
    ),
  };
}

/**
 * Whether `held` (a caller's effective rules, possibly `*`) covers every rule of
 * the capability's closure. Used by the escalation guard: a caller may only
 * grant capabilities they hold themselves.
 */
export function holdsCapability({
  held,
  capabilityId,
  registry,
}: {
  held: readonly string[];
  capabilityId: string;
  registry: CapabilityRegistry;
}): boolean {
  if (held.includes("*")) return true;
  const rules = rulesForCapabilities({ ids: [capabilityId], registry });
  return rules.every((rule) => isRuleGranted({ granted: held, rule }));
}
