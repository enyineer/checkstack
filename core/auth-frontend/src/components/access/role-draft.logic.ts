import {
  buildClonedName,
  type CapabilityDefinition,
} from "@checkstack/common";
import {
  normalizeRoleCapabilityDraft,
  type CapabilityCatalog,
  type RoleBasePreset,
  type RoleDto,
} from "@checkstack/auth-common";
import { catalogToRegistry } from "../../lib/capability-registry";

/** What the role editor edits. `selected` is the set ticked directly. */
export interface RoleEditorState {
  name: string;
  description: string;
  basePreset: RoleBasePreset;
  selected: ReadonlySet<string>;
  extraRules: readonly string[];
}

/** What the editor opens for. */
export type RoleEditorMode = "create" | "edit" | "clone";

/** Capabilities of a base preset on this instance (empty for `none`). */
export function basePresetIds({
  catalog,
  basePreset,
}: {
  catalog: CapabilityCatalog;
  basePreset: RoleBasePreset;
}): string[] {
  if (basePreset === "none") return [];
  return (
    catalog.presets.find((preset) => preset.id === basePreset)?.capabilityIds ??
    []
  );
}

/**
 * The editor state a role opens with.
 *
 * - `create`: blank, starting from `none`.
 * - `edit`: the role as stored (`(base + added) - removed`).
 * - `clone`: the same, with a copy name. Duplicating the built-in Admin preset
 *   starts from Editor with every capability ticked (Admin is a wildcard, not a
 *   list, so it is expressed as "everything").
 */
export function seedRoleEditorState({
  role,
  catalog,
  mode,
}: {
  role?: RoleDto;
  catalog: CapabilityCatalog;
  mode: RoleEditorMode;
}): RoleEditorState {
  if (!role || mode === "create") {
    return {
      name: "",
      description: "",
      basePreset: "none",
      selected: new Set(),
      extraRules: [],
    };
  }
  const name =
    mode === "clone" ? buildClonedName({ name: role.name }) : role.name;
  const description = role.description ?? "";

  if (role.kind === "preset") {
    const isAdmin = role.id === "admin";
    const basePreset: RoleBasePreset = isAdmin
      ? "editor"
      : (role.id as RoleBasePreset);
    const all = catalog.groups.flatMap((group) =>
      group.capabilities.map((capability) => capability.id),
    );
    return {
      name,
      description,
      basePreset,
      selected: new Set(
        isAdmin ? all : basePresetIds({ catalog, basePreset }),
      ),
      extraRules: [],
    };
  }

  const base = new Set(basePresetIds({ catalog, basePreset: role.basePreset }));
  const selected = new Set([...base, ...role.capabilities.added]);
  for (const id of role.capabilities.removed) selected.delete(id);
  return {
    name,
    description,
    basePreset: role.basePreset,
    selected,
    extraRules: role.extraRules,
  };
}

/**
 * Switch the base preset. The ticked capabilities become the new preset's, plus
 * whatever the admin had added on top of the old preset; removals relative to
 * the old preset are dropped (they described a different starting point).
 */
export function applyBasePreset({
  state,
  basePreset,
  catalog,
}: {
  state: RoleEditorState;
  basePreset: RoleBasePreset;
  catalog: CapabilityCatalog;
}): RoleEditorState {
  const oldBase = new Set(basePresetIds({ catalog, basePreset: state.basePreset }));
  const added = [...state.selected].filter((id) => !oldBase.has(id));
  const selected = new Set([
    ...basePresetIds({ catalog, basePreset }),
    ...added,
  ]);
  return { ...state, basePreset, selected };
}

/** The API draft of an editor state: `(selected - base)` added, `(base - selected)` removed. */
export function toCapabilityDraft({
  state,
  catalog,
}: {
  state: RoleEditorState;
  catalog: CapabilityCatalog;
}): {
  basePreset: RoleBasePreset;
  addedCapabilities: string[];
  removedCapabilities: string[];
  extraRules: string[];
} {
  const registry: CapabilityDefinition[] = catalogToRegistry({ catalog });
  const draft = normalizeRoleCapabilityDraft({
    draft: {
      basePreset: state.basePreset,
      added: [...state.selected],
      removed: basePresetIds({ catalog, basePreset: state.basePreset }).filter(
        (id) => !state.selected.has(id),
      ),
    },
    registry,
  });
  return {
    basePreset: draft.basePreset,
    addedCapabilities: [...draft.added],
    removedCapabilities: [...draft.removed],
    extraRules: [...state.extraRules].toSorted(),
  };
}

/** Whether the name is acceptable (the server requires 1-100 characters). */
export function validateRoleName({ name }: { name: string }): string | undefined {
  const trimmed = name.trim();
  if (trimmed === "") return "Give the role a name.";
  if (trimmed.length > 100) return "Use at most 100 characters.";
  return undefined;
}

/** Whether two editor states describe the same role. */
export function roleEditorStatesEqual({
  a,
  b,
}: {
  a: RoleEditorState;
  b: RoleEditorState;
}): boolean {
  if (a.name !== b.name || a.description !== b.description) return false;
  if (a.basePreset !== b.basePreset) return false;
  if (a.selected.size !== b.selected.size) return false;
  for (const id of a.selected) if (!b.selected.has(id)) return false;
  const rulesA = [...a.extraRules].toSorted().join("\n");
  const rulesB = [...b.extraRules].toSorted().join("\n");
  return rulesA === rulesB;
}
