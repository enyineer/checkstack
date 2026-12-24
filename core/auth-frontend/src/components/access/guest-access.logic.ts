import { isRuleGranted, rulesForCapabilities } from "@checkstack/common";
import {
  coverRulesWithCapabilities,
  describeRuleAccess,
  effectiveRulesForRole,
  grantSameAccess,
  type CapabilityCatalog,
  type RoleDto,
} from "@checkstack/auth-common";
import { catalogEntryIndex, catalogToRegistry } from "../../lib/capability-registry";

/**
 * What visitors who are not signed in can open. Everything here starts from the
 * access rules the Anonymous role really grants (`role.accessRules`), never from
 * its capabilities alone: published status pages, public dashboards and wall
 * screens are open by default through rules of their own.
 */

type VisitorRole = Pick<RoleDto, "accessRules" | "capabilities">;

/** What is picked on the page: nothing, a guest preset by id, or `custom`. */
export type GuestChoice = string;

export interface GuestSelection {
  choice: GuestChoice;
  /** The permissions ticked by hand; only used for `custom`. */
  selected: ReadonlySet<string>;
  /** Rules ticked on their own, without their permission; only for `custom`. */
  extraRules: ReadonlySet<string>;
}

export interface GuestDraft {
  basePreset: "none";
  addedCapabilities: string[];
  removedCapabilities: string[];
  extraRules: string[];
}

/** The draft that makes the Anonymous role hold exactly the choice, and nothing besides. */
export function guestDraft({
  selection: { choice, selected, extraRules },
  catalog,
}: {
  selection: GuestSelection;
  catalog: CapabilityCatalog;
}): GuestDraft {
  const preset = catalog.guestPresets.find((candidate) => candidate.id === choice);
  const added = choice === "custom" ? [...selected] : (preset?.capabilityIds ?? []);
  const single = choice === "custom" ? [...extraRules] : (preset?.extraRules ?? []);
  const granted = rulesForCapabilities({ ids: added, registry: catalogToRegistry({ catalog }) });
  return {
    basePreset: "none",
    addedCapabilities: added.toSorted(),
    removedCapabilities: [],
    extraRules: single.filter((rule) => !isRuleGranted({ granted, rule })).toSorted(),
  };
}

/** Every access rule a draft grants. */
export function rulesOfGuestDraft({
  draft,
  catalog,
}: {
  draft: Pick<GuestDraft, "addedCapabilities" | "extraRules">;
  catalog: CapabilityCatalog;
}): string[] {
  return effectiveRulesForRole({
    draft: { basePreset: "none", added: draft.addedCapabilities, removed: [] },
    extraRules: draft.extraRules,
    registry: catalogToRegistry({ catalog }),
  });
}

/** The selection that describes what is stored, whichever way it was granted. */
export function storedGuestSelection({
  catalog,
  role,
}: {
  catalog: CapabilityCatalog;
  role: VisitorRole;
}): GuestSelection {
  const rules = role.accessRules;
  const registry = catalogToRegistry({ catalog });
  const known = new Set(registry.map((capability) => capability.id));
  const selected = new Set([
    ...role.capabilities.added.filter((id) => known.has(id)),
    ...coverRulesWithCapabilities({ rules, registry, publicSafeOnly: true }).capabilityIds,
  ]);
  const granted = rulesForCapabilities({ ids: [...selected], registry });
  const extraRules = new Set(rules.filter((rule) => !isRuleGranted({ granted, rule })));

  const preset = catalog.guestPresets.find((candidate) =>
    grantSameAccess({
      a: rules,
      b: rulesOfGuestDraft({
        draft: guestDraft({
          selection: { choice: candidate.id, selected, extraRules },
          catalog,
        }),
        catalog,
      }),
    }),
  );
  const choice = rules.length === 0 ? "none" : (preset?.id ?? "custom");
  return { choice, selected, extraRules };
}

/** Whether saving the draft would change what visitors can see. */
export function guestAccessDirty({
  draft,
  catalog,
  role,
}: {
  draft: GuestDraft;
  catalog: CapabilityCatalog;
  role: Pick<RoleDto, "accessRules">;
}): boolean {
  return !grantSameAccess({ a: rulesOfGuestDraft({ draft, catalog }), b: role.accessRules });
}

/** One thing visitors can have without what its permission normally needs. */
export interface GuestSingleOption {
  ruleId: string;
  /** The permission it belongs to; undefined when no single one stands for it. */
  title: string | undefined;
  /** Titles of what is left out, e.g. "View systems". */
  without: string[];
}

/**
 * What "Choose yourself" offers besides the list of permissions: rules that are
 * held, or that a preset grants, on their own. A rule that a ticked permission
 * already includes is not offered twice.
 */
export function guestSingleOptions({
  catalog,
  stored,
  current,
}: {
  catalog: CapabilityCatalog;
  stored: GuestSelection;
  current: GuestSelection;
}): GuestSingleOption[] {
  const registry = catalogToRegistry({ catalog });
  const index = catalogEntryIndex({ catalog });
  const granted = rulesForCapabilities({ ids: [...current.selected], registry });
  const candidates = new Set([
    ...stored.extraRules,
    ...current.extraRules,
    ...catalog.guestPresets.flatMap((preset) => preset.extraRules),
  ]);
  return [...candidates]
    .filter((rule) => !isRuleGranted({ granted, rule }))
    .toSorted()
    .map((ruleId) => {
      const owner = registry.find(
        (capability) => capability.ruleIds.length === 1 && capability.ruleIds[0] === ruleId,
      );
      return {
        ruleId,
        title: owner?.title,
        without: (owner?.requires ?? []).map((id) => index.get(id)?.title ?? "").filter(Boolean),
      };
    });
}

/** One feature a guest can use, with what exactly. */
export interface GuestArea {
  title: string;
  capabilities: { id: string; title: string; description: string }[];
}

/** What visitors can open: features with their permissions, and rules no permission names. */
export interface GuestAccess {
  areas: GuestArea[];
  otherRules: string[];
}

/** The honest answer to "what can people see without signing in?", from the rules. */
export function describeGuestAccess({
  catalog,
  rules,
}: {
  catalog: CapabilityCatalog;
  rules: readonly string[];
}): GuestAccess {
  const { capabilityIds, otherRules } = describeRuleAccess({
    rules,
    registry: catalogToRegistry({ catalog }),
  });
  const held = new Set(capabilityIds);
  const areas = catalog.groups
    .map((group) => ({
      title: group.title,
      capabilities: group.capabilities
        .filter((capability) => held.has(capability.id))
        .map(({ id, title, description }) => ({ id, title, description })),
    }))
    .filter((area) => area.capabilities.length > 0)
    .toSorted((a, b) => a.title.localeCompare(b.title));
  return { areas, otherRules };
}

/** How many permissions the one-line summary names before it counts the rest. */
const NAMED_IN_SUMMARY = 4;

/** One sentence for the Roles page. */
export function visitorSummary({
  role,
  catalog,
}: {
  role: Pick<RoleDto, "accessRules">;
  /** Undefined while it loads or when it could not be loaded. */
  catalog: CapabilityCatalog | undefined;
}): string {
  if (role.accessRules.length === 0) return "Right now they only see the sign-in page.";
  if (!catalog) return "Right now they can see some things without signing in.";
  const { areas, otherRules } = describeGuestAccess({ catalog, rules: role.accessRules });
  const titles = areas.flatMap((area) => area.capabilities.map((entry) => entry.title));
  const named = titles.slice(0, NAMED_IN_SUMMARY);
  const rest = titles.length - named.length + otherRules.length;
  const parts = [...named, ...(rest > 0 ? [`${rest} more`] : [])];
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `Right now they have: ${list}.`;
}
