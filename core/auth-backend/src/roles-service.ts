import { ORPCError } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import {
  CAPABILITY_LEVELS,
  PRESET_ROLES,
  isRuleGranted,
  presetForLevel,
  type CapabilityDefinition,
  unknownName,
  noLongerExistsText,
} from "@checkstack/common";
import {
  GUEST_ACCESS_PRESETS,
  describeRuleAccess,
  diffRoleAccess,
  effectiveRulesForRole,
  holdsCapability,
  normalizeRoleCapabilityDraft,
  resolveRoleCapabilities,
  roleKindOf,
  validateRoleDraft,
  type CapabilityCatalog,
  type PreviewRoleChangeInput,
  type PreviewRoleChangeOutput,
  type RoleBasePreset,
  type RoleDraft,
  type RoleDraftIssue,
  type RoleDto,
} from "@checkstack/auth-common";
import { ADMIN_ROLE_ID, ANONYMOUS_ROLE_ID } from "./role-ids";
import { presetRoleRules } from "./role-rules";
import type { RoleRecord, RoleRepository } from "./role-repository";
import type { RoleDefinitionWrite } from "./role-membership-store";

// =============================================================================
// ROLES SERVICE
//
// The role logic the router and the AI tool share: describing roles, the
// capability catalog, previewing a change (every issue at once), checking that
// the caller may grant what they grant, and turning a draft (or a legacy flat
// rule list) into the stored definition. No I/O except through the injected
// repository, so it is unit-tested with an in-memory one.
// =============================================================================

/** A registered access rule, as the router knows it. */
export interface RegisteredRule {
  id: string;
  description?: string;
  anonymousUsable?: boolean;
}

/** A role's definition draft: the fields a client sends. */
export interface RoleDefinitionDraft {
  basePreset: RoleBasePreset;
  added: string[];
  removed: string[];
  extraRules: string[];
}

/**
 * Last-resort heading for a plugin that declares no `title` (the registry
 * validation and `check:capabilities` reject that; this only keeps the catalog
 * total). Never the normal path: the title comes from the plugin's metadata.
 */
function fallbackTitleOfPlugin({ pluginId }: { pluginId: string }): string {
  const words = pluginId.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The capability registry grouped by plugin, with presets and guest presets. */
export function buildCapabilityCatalog({
  registry,
}: {
  registry: readonly CapabilityDefinition[];
}): CapabilityCatalog {
  const byTitle = Map.groupBy(registry, (capability) => groupTitleOf({ capability }));
  const groups = [...byTitle.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([title, capabilities]) => ({
      pluginId: capabilities[0]!.pluginId,
      title,
      capabilities: capabilities.map((capability) => ({
        id: capability.id,
        key: capability.key,
        pluginId: capability.pluginId,
        title: capability.title,
        description: capability.description,
        level: capability.level,
        requires: [...capability.requires],
        publicSafe: capability.publicSafe,
        scopedBy: capability.scopedBy
          ? { type: capability.scopedBy.type, via: capability.scopedBy.via }
          : undefined,
        ruleIds: [...capability.ruleIds],
      })),
    }));
  return {
    levels: [...CAPABILITY_LEVELS],
    groups,
    presets: PRESET_ROLES.map((preset) => {
      const computed = presetForLevel({ level: preset.level, registry });
      return {
        id: preset.id,
        title: preset.title,
        description: preset.description,
        level: preset.level,
        wildcard: computed.wildcard,
        capabilityIds: computed.capabilityIds,
      };
    }),
    guestPresets: GUEST_ACCESS_PRESETS.map((preset) => ({
      id: preset.id,
      title: preset.title,
      description: preset.description,
      capabilityIds: [...preset.capabilityIds],
      extraRules: preset.extraRules.filter((rule) =>
        registry.some((capability) => capability.ruleIds.includes(rule)),
      ),
    })),
  };
}

/** A role as the API returns it. */
export function describeRole({
  record,
  registry,
  allRuleIds,
}: {
  record: RoleRecord;
  registry: readonly CapabilityDefinition[];
  allRuleIds: readonly string[];
}): RoleDto {
  const kind = roleKindOf({ roleId: record.id });
  const preset = PRESET_ROLES.find((candidate) => candidate.id === record.id);
  if (preset) {
    const computed = presetForLevel({ level: preset.level, registry });
    return {
      id: record.id,
      name: preset.title,
      description: preset.description,
      accessRules:
        record.id === ADMIN_ROLE_ID
          ? [...allRuleIds].toSorted()
          : (presetRoleRules({ roleId: record.id, registry }) ?? []),
      isSystem: true,
      isAssignable: true,
      kind,
      basePreset: "none",
      capabilities: {
        added: [],
        removed: [],
        effective:
          record.id === ADMIN_ROLE_ID
            ? registry.map((capability) => capability.id).toSorted()
            : computed.capabilityIds,
      },
      extraRules: [],
    };
  }
  const draft = {
    basePreset: record.basePreset,
    added: record.added,
    removed: record.removed,
  };
  const resolved = resolveRoleCapabilities({ draft, registry });
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    accessRules: effectiveRulesForRole({
      draft,
      extraRules: record.extraRules,
      registry,
    }),
    isSystem: record.isSystem,
    // The Anonymous role cannot be assigned to users - it's for unauthenticated access
    isAssignable: record.id !== ANONYMOUS_ROLE_ID,
    kind,
    basePreset: record.basePreset,
    capabilities: {
      added: [...record.added].toSorted(),
      removed: [...record.removed].toSorted(),
      effective: resolved.effectiveCapabilityIds,
    },
    extraRules: [...record.extraRules].toSorted(),
  };
}

/** The definition draft of a stored role. */
export function draftOfRecord({ record }: { record: RoleRecord }): RoleDefinitionDraft {
  return {
    basePreset: record.basePreset,
    added: [...record.added],
    removed: [...record.removed],
    extraRules: [...record.extraRules],
  };
}

/** Apply the fields a client sent over the current definition (omitted fields keep their value). */
export function mergeDraft({
  current,
  input,
}: {
  current: RoleDefinitionDraft;
  input: Pick<
    PreviewRoleChangeInput,
    "basePreset" | "addedCapabilities" | "removedCapabilities" | "extraRules"
  >;
}): RoleDefinitionDraft {
  return {
    basePreset: input.basePreset ?? current.basePreset,
    added: input.addedCapabilities ?? current.added,
    removed: input.removedCapabilities ?? current.removed,
    extraRules: input.extraRules ?? current.extraRules,
  };
}

/** Issue codes that only the service produces (not the pure draft validator). */
const READ_ONLY_ROLE_ISSUE: RoleDraftIssue = {
  code: "read-only-role",
  path: "roleId",
  message: "Built-in roles cannot be changed.",
  fix: "Create a custom role that starts from the preset (basePreset) and add or remove capabilities.",
};

/** Validate a draft for a role of `kind`; every issue at once. */
export function validateDefinitionDraft({
  kind,
  draft,
  registry,
  accessRules,
  current,
}: {
  kind: "custom" | "anonymous";
  draft: RoleDefinitionDraft;
  registry: readonly CapabilityDefinition[];
  accessRules: readonly RegisteredRule[];
  /** What the role stores now; undefined for a new role. */
  current: RoleDefinitionDraft | undefined;
}): RoleDraftIssue[] {
  const roleDraft: RoleDraft = {
    kind,
    basePreset: draft.basePreset,
    added: draft.added,
    removed: draft.removed,
    extraRules: draft.extraRules,
  };
  return validateRoleDraft({
    draft: roleDraft,
    registry,
    knownRuleIds: new Set(accessRules.map((rule) => rule.id)),
    anonymousUsableRuleIds: new Set(
      accessRules.filter((rule) => rule.anonymousUsable).map((rule) => rule.id),
    ),
    existingExtraRules: current?.extraRules,
    existingCapabilities: current,
  });
}

/** The stored form of a validated draft (normalized, with `extraRules` de-duplicated). */
export function toDefinitionWrite({
  draft,
  registry,
}: {
  draft: RoleDefinitionDraft;
  registry: readonly CapabilityDefinition[];
}): RoleDefinitionWrite {
  const normalized = normalizeRoleCapabilityDraft({ draft, registry });
  return {
    basePreset: normalized.basePreset,
    addedCapabilityIds: normalized.added,
    removedCapabilityIds: normalized.removed,
    extraRuleIds: [...new Set(draft.extraRules)].toSorted(),
  };
}

function summarizeAccess({
  draft,
  registry,
}: {
  draft: RoleDefinitionDraft;
  registry: readonly CapabilityDefinition[];
}): { effectiveCapabilityIds: string[]; rules: string[] } {
  const resolved = resolveRoleCapabilities({
    draft: { basePreset: draft.basePreset, added: draft.added, removed: draft.removed },
    registry,
  });
  return {
    effectiveCapabilityIds: resolved.effectiveCapabilityIds,
    rules: effectiveRulesForRole({
      draft: { basePreset: draft.basePreset, added: draft.added, removed: draft.removed },
      extraRules: draft.extraRules,
      registry,
    }),
  };
}

/**
 * The same access, also naming the capabilities that raw rules open. A public
 * default is a raw rule: without this, taking it away would lose "nothing" and
 * granting its capability would gain something people already have.
 */
function withOpenedCapabilities({
  access,
  registry,
}: {
  access: { effectiveCapabilityIds: string[]; rules: string[] };
  registry: readonly CapabilityDefinition[];
}): { effectiveCapabilityIds: string[]; rules: string[] } {
  const { capabilityIds } = describeRuleAccess({ rules: access.rules, registry });
  return {
    effectiveCapabilityIds: [
      ...new Set([...access.effectiveCapabilityIds, ...capabilityIds]),
    ].toSorted(),
    rules: access.rules,
  };
}

function titleList({
  ids,
  registry,
}: {
  ids: readonly string[];
  registry: readonly CapabilityDefinition[];
}): string {
  const titles = new Map(registry.map((capability) => [capability.id, capability.title]));
  return ids.map((id) => titles.get(id) ?? unknownName({ thing: "permission" })).join(", ");
}

/** The heading a capability is listed under. */
function groupTitleOf({ capability }: { capability: CapabilityDefinition }): string {
  return (
    capability.group ??
    capability.pluginTitle ??
    fallbackTitleOfPlugin({ pluginId: capability.pluginId })
  );
}

/** The areas whose settings the given capabilities change; seeing them is not enough. */
function changesSettingsOf({
  ids,
  registry,
}: {
  ids: readonly string[];
  registry: readonly CapabilityDefinition[];
}): string[] {
  const wanted = new Set(ids);
  const areas = registry
    .filter(
      (capability) =>
        wanted.has(capability.id) &&
        capability.rules.some((rule) => rule.level !== "read"),
    )
    .map((capability) => groupTitleOf({ capability }));
  return [...new Set(areas)].toSorted((a, b) => a.localeCompare(b));
}

function plural({ count, word }: { count: number; word: string }): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Dry run of creating or changing a role: validation issues (all at once), the
 * capabilities and rules gained and lost, the affected principals and warnings.
 * Nothing is written.
 */
export async function previewRoleChange({
  input,
  repository,
  registry,
  accessRules,
}: {
  input: PreviewRoleChangeInput;
  repository: RoleRepository;
  registry: readonly CapabilityDefinition[];
  accessRules: readonly RegisteredRule[];
}): Promise<PreviewRoleChangeOutput> {
  const empty = {
    gainedCapabilities: [],
    lostCapabilities: [],
    gainedRules: [],
    lostRules: [],
    adminLevelGained: [],
  };
  const record = input.roleId
    ? await repository.getRole({ roleId: input.roleId })
    : undefined;
  if (input.roleId && !record) {
    return {
      valid: false,
      issues: [
        {
          code: "unknown-role",
          path: "roleId",
          message: noLongerExistsText({ thing: "role" }),
          fix: "Pick a role id from auth.getRoles, or omit roleId to preview a new role.",
        },
      ],
      summary: noLongerExistsText({ thing: "role" }),
      diff: empty,
      effectiveCapabilities: [],
      affected: { users: 0, applications: 0, guests: false },
      warnings: [],
    };
  }
  if (record && roleKindOf({ roleId: record.id }) === "preset") {
    return {
      valid: false,
      issues: [READ_ONLY_ROLE_ISSUE],
      summary: `${record.name} is a built-in role and cannot be changed.`,
      diff: empty,
      effectiveCapabilities: [],
      affected: { users: 0, applications: 0, guests: false },
      warnings: [],
    };
  }

  const kind = record && record.id === ANONYMOUS_ROLE_ID ? "anonymous" : "custom";
  const current: RoleDefinitionDraft = record
    ? draftOfRecord({ record })
    : { basePreset: "none", added: [], removed: [], extraRules: [] };
  const next = mergeDraft({ current, input });
  const issues = validateDefinitionDraft({
    kind,
    draft: next,
    registry,
    accessRules,
    current,
  });

  const after = summarizeAccess({ draft: next, registry });
  const diff = diffRoleAccess({
    before: withOpenedCapabilities({
      access: summarizeAccess({ draft: current, registry }),
      registry,
    }),
    after: withOpenedCapabilities({ access: after, registry }),
    registry,
  });
  const affected = record
    ? await repository.countMembers({ roleId: record.id })
    : { users: 0, applications: 0 };

  const warnings: string[] = [];
  const settingsAreas = changesSettingsOf({ ids: diff.adminLevelGained, registry });
  if (settingsAreas.length > 0) {
    warnings.push(`This role can change settings for everyone: ${settingsAreas.join(", ")}.`);
  }
  if (kind === "anonymous") {
    warnings.push(
      "This changes what every visitor who is not signed in can see. Private systems stay hidden.",
    );
  }

  const name = input.name ?? record?.name ?? "the new role";
  const parts = [
    diff.gainedCapabilities.length > 0 &&
      `gains ${plural({ count: diff.gainedCapabilities.length, word: "permission" })} (${titleList({ ids: diff.gainedCapabilities, registry })})`,
    diff.lostCapabilities.length > 0 &&
      `loses ${plural({ count: diff.lostCapabilities.length, word: "permission" })} (${titleList({ ids: diff.lostCapabilities, registry })})`,
  ].filter(Boolean);
  const summary =
    `${record ? `Change "${name}"` : `Create "${name}"`}: ` +
    (parts.length > 0 ? `${parts.join(", ")}.` : record ? "nobody's access changes." : `holds ${plural({ count: after.effectiveCapabilityIds.length, word: "permission" })}.`) +
    (record
      ? ` Affects ${plural({ count: affected.users, word: "user" })} and ${plural({ count: affected.applications, word: "application" })}${kind === "anonymous" ? " and every visitor who is not signed in" : ""}.`
      : "");

  return {
    valid: issues.length === 0,
    issues,
    summary,
    diff,
    effectiveCapabilities: after.effectiveCapabilityIds,
    affected: { ...affected, guests: kind === "anonymous" },
    warnings,
  };
}

/** Throw BAD_REQUEST listing every issue (path, message, fix) of an invalid draft. */
export function assertValidDraft({ issues }: { issues: readonly RoleDraftIssue[] }): void {
  if (issues.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message:
      `The role draft is invalid. Fix these and try again:\n` +
      issues
        .map((issue) => `- ${issue.path}: ${issue.message} ${issue.fix}`)
        .join("\n"),
    data: { issues },
  });
}

function isWildcardOrServiceCaller({ caller }: { caller: AuthUser | undefined }): boolean {
  if (caller?.type === "service") return true;
  return (caller?.accessRules ?? []).includes("*");
}

/**
 * Escalation guard: a caller may only grant capabilities (and raw rules) they
 * hold themselves. Compares what the role gains (capabilities including their
 * `requires`, and rules). Admin (`*`) and trusted services may grant anything.
 */
export function assertCallerMayGrant({
  caller,
  before,
  after,
  registry,
}: {
  caller: AuthUser | undefined;
  before: RoleDefinitionDraft;
  after: RoleDefinitionDraft;
  registry: readonly CapabilityDefinition[];
}): void {
  if (isWildcardOrServiceCaller({ caller })) return;
  const held = caller?.type === "service" ? [] : (caller?.accessRules ?? []);
  const diff = diffRoleAccess({
    before: summarizeAccess({ draft: before, registry }),
    after: summarizeAccess({ draft: after, registry }),
    registry,
  });
  const missingCapabilities = diff.gainedCapabilities.filter(
    (capabilityId) => !holdsCapability({ held, capabilityId, registry }),
  );
  const missingRules = diff.gainedRules.filter(
    (rule) => !isRuleGranted({ granted: held, rule }),
  );
  if (missingCapabilities.length === 0 && missingRules.length === 0) return;
  const what = [
    missingCapabilities.length > 0
      ? `capabilities ${titleList({ ids: missingCapabilities, registry })}`
      : undefined,
    missingRules.length > 0 && missingCapabilities.length === 0
      ? `access rules ${missingRules.join(", ")}`
      : undefined,
  ].filter(Boolean);
  throw new ORPCError("FORBIDDEN", {
    message:
      `You cannot grant ${what.join(" and ")}: you do not hold them yourself ` +
      `(a role manager may only hand out access they have).`,
  });
}

/** The rule ids a draft grants (capabilities and extra rules). */
export function rulesOfDraft({
  draft,
  registry,
}: {
  draft: RoleDefinitionDraft;
  registry: readonly CapabilityDefinition[];
}): string[] {
  return summarizeAccess({ draft, registry }).rules;
}
