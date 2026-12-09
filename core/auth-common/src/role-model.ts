import { z } from "zod";
import {
  CAPABILITY_LEVELS,
  capabilityLevelRank,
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
 *   (granting them has no effect). Only NEW additions are reported: pass
 *   `existingExtraRules` so grandfathered rules never wedge an existing role.
 */
export function validateRoleDraft({
  draft,
  registry,
  knownRuleIds,
  anonymousUsableRuleIds,
  existingExtraRules = [],
}: {
  draft: RoleDraft;
  registry: CapabilityRegistry;
  knownRuleIds: ReadonlySet<string>;
  anonymousUsableRuleIds?: ReadonlySet<string>;
  existingExtraRules?: readonly string[];
}): RoleDraftIssue[] {
  const issues: RoleDraftIssue[] = [];
  const known = new Map<string, CapabilityDefinition>();
  const list: readonly CapabilityDefinition[] =
    registry instanceof Map ? [...registry.values()] : (registry as readonly CapabilityDefinition[]);
  for (const capability of list) known.set(capability.id, capability);

  const removed = new Set(draft.removed);
  for (const [index, id] of draft.added.entries()) {
    const path = `addedCapabilities.${index}`;
    const capability = known.get(id);
    if (!capability) {
      issues.push({
        code: "unknown-capability",
        path,
        message: `Capability "${id}" does not exist on this instance.`,
        fix: "Pick an id from auth.getCapabilities.",
      });
      continue;
    }
    if (removed.has(id)) {
      issues.push({
        code: "capability-added-and-removed",
        path,
        message: `Capability "${id}" is both added and removed.`,
        fix: "Remove it from either addedCapabilities or removedCapabilities.",
      });
    }
    if (draft.kind === "anonymous" && !capability.publicSafe) {
      issues.push({
        code: "not-public-safe",
        path,
        message: `"${capability.title}" (${id}) is not public-safe, so the Anonymous role cannot hold it.`,
        fix: "Only capabilities marked publicSafe in auth.getCapabilities may be granted to guests; or apply a guest preset.",
      });
    }
  }
  for (const [index, id] of draft.removed.entries()) {
    if (!known.has(id)) {
      issues.push({
        code: "unknown-capability",
        path: `removedCapabilities.${index}`,
        message: `Capability "${id}" does not exist on this instance.`,
        fix: "Pick an id from auth.getCapabilities.",
      });
    }
  }

  if (draft.kind === "anonymous" && draft.basePreset !== "none") {
    issues.push({
      code: "anonymous-base-preset",
      path: "basePreset",
      message:
        "The Anonymous role cannot start from a preset: presets contain capabilities that are not public-safe.",
      fix: 'Use basePreset "none" and add public-safe capabilities (or apply a guest preset).',
    });
  }

  for (const [index, ruleId] of draft.extraRules.entries()) {
    const path = `extraRules.${index}`;
    if (!knownRuleIds.has(ruleId)) {
      issues.push({
        code: "unknown-rule",
        path,
        message: `Access rule "${ruleId}" does not exist on this instance.`,
        fix: "Pick an id from auth.getAccessRules, or grant a capability instead.",
      });
      continue;
    }
    if (
      draft.kind === "anonymous" &&
      anonymousUsableRuleIds &&
      !anonymousUsableRuleIds.has(ruleId) &&
      !existingExtraRules.includes(ruleId)
    ) {
      issues.push({
        code: "inert-public-rule",
        path,
        message: `Access rule "${ruleId}" cannot be granted to the Anonymous role: no public endpoint uses it, so only signed-in callers could ever exercise it.`,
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
      message: `Capability "${forced.capabilityId}" is removed but stays granted because ${forced.requiredBy.join(", ")} require it.`,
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
          message: `"${capability.title}" (${id}) is required by a granted capability but is not public-safe.`,
          fix: "Drop the capability that requires it; guests may only hold public-safe capabilities.",
        });
      }
    }
  }
  return issues;
}

/**
 * Normalise a draft for storage: unknown ids dropped, `added` limited to what
 * the base preset does not already contain, `removed` limited to what it does,
 * both sorted and de-duplicated.
 */
export function normalizeRoleCapabilityDraft({
  draft,
  registry,
}: {
  draft: RoleCapabilityDraft;
  registry: CapabilityRegistry;
}): RoleCapabilityDraft {
  const list: readonly CapabilityDefinition[] =
    registry instanceof Map ? [...registry.values()] : (registry as readonly CapabilityDefinition[]);
  const knownIds = new Set(list.map((capability) => capability.id));
  const base = new Set(basePresetCapabilityIds({ basePreset: draft.basePreset, registry }));
  const added = [...new Set(draft.added)]
    .filter((id) => knownIds.has(id) && !base.has(id))
    .toSorted();
  const removed = [...new Set(draft.removed)]
    .filter((id) => knownIds.has(id) && base.has(id))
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
  const list: readonly CapabilityDefinition[] =
    registry instanceof Map ? [...registry.values()] : (registry as readonly CapabilityDefinition[]);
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

/** Highest capability level among `ids` (view when none). */
export function highestCapabilityLevel({
  ids,
  registry,
}: {
  ids: readonly string[];
  registry: CapabilityRegistry;
}): CapabilityLevel {
  const list: readonly CapabilityDefinition[] =
    registry instanceof Map ? [...registry.values()] : (registry as readonly CapabilityDefinition[]);
  const wanted = new Set(ids);
  let best: CapabilityLevel = CAPABILITY_LEVELS[0];
  for (const capability of list) {
    if (wanted.has(capability.id) && capabilityLevelRank({ level: capability.level }) > capabilityLevelRank({ level: best })) {
      best = capability.level;
    }
  }
  return best;
}
