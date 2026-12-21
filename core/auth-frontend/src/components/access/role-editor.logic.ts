import type { EditorIssue } from "@checkstack/ui";
import type { CapabilityCatalog, RoleDto } from "@checkstack/auth-common";
import { effectiveOf } from "./capability-matrix.logic";
import {
  validateRoleName,
  type RoleEditorMode,
  type RoleEditorState,
} from "./role-draft.logic";
import { plural } from "../../lib/capability-registry";

/**
 * Pure rules of the full-page role editor (`RoleEditorPage`): which role the
 * URL opens, what blocks a save, whether the draft changed and the save-bar
 * summary. See `role-editor.logic.test.ts`.
 */

/** The editor's sections, in the order an admin decides them. */
export type RoleSectionId = "basics" | "start" | "capabilities" | "advanced";

export const ROLE_EDITOR_SECTIONS = [
  { id: "basics", title: "Basics" },
  { id: "start", title: "Starting point" },
  { id: "capabilities", title: "Capabilities" },
  { id: "advanced", title: "Extra access rules" },
] as const satisfies ReadonlyArray<{ id: RoleSectionId; title: string }>;

/** DOM id of the name field (the anchor of the name blocker). */
export const ROLE_NAME_FIELD_ID = "role-name";

/** What the editor URL opens. */
export type RoleEditorTarget =
  | { kind: "ready"; mode: RoleEditorMode; role?: RoleDto }
  | { kind: "not-found" }
  /** A built-in preset or the guest role: not edited here. */
  | { kind: "read-only"; role: RoleDto };

/**
 * Resolve the editor URL against the role list.
 *
 * - `/roles/new`: a blank role.
 * - `/roles/new?from=<id>`: a duplicate of that role (any kind, presets too).
 * - `/roles/<id>`: edit that custom role. A preset is read-only (duplicate it
 *   instead) and the guest role is edited in Guest access.
 */
export function resolveRoleEditorTarget({
  roleId,
  fromRoleId,
  roles,
}: {
  /** The `:roleId` of the edit route; undefined on the create route. */
  roleId?: string;
  /** The `?from=` of the create route. */
  fromRoleId?: string | null;
  roles: readonly RoleDto[];
}): RoleEditorTarget {
  if (roleId !== undefined) {
    const role = roles.find((candidate) => candidate.id === roleId);
    if (!role) return { kind: "not-found" };
    if (role.kind !== "custom") return { kind: "read-only", role };
    return { kind: "ready", mode: "edit", role };
  }
  if (fromRoleId) {
    const role = roles.find((candidate) => candidate.id === fromRoleId);
    if (!role) return { kind: "not-found" };
    return { kind: "ready", mode: "clone", role };
  }
  return { kind: "ready", mode: "create" };
}

/** What blocks a save (the server review checks the rest). */
export function roleEditorIssues({
  state,
}: {
  state: Pick<RoleEditorState, "name">;
}): EditorIssue<RoleSectionId>[] {
  const nameError = validateRoleName({ name: state.name });
  return nameError
    ? [{ section: "basics", anchor: ROLE_NAME_FIELD_ID, message: nameError }]
    : [];
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/** Whether the draft differs from what the editor opened with. */
export function isRoleDraftDirty({
  state,
  initial,
}: {
  state: RoleEditorState;
  initial: RoleEditorState;
}): boolean {
  return (
    state.name !== initial.name ||
    state.description !== initial.description ||
    state.basePreset !== initial.basePreset ||
    !sameSet(state.selected, initial.selected) ||
    !sameSet(new Set(state.extraRules), new Set(initial.extraRules))
  );
}

/** Held capabilities of a draft, and how many of them are admin-level. */
export function roleCapabilityCounts({
  state,
  catalog,
}: {
  state: Pick<RoleEditorState, "selected">;
  catalog: CapabilityCatalog;
}): { held: number; adminLevel: number } {
  const effective = effectiveOf({ selected: state.selected, catalog });
  const adminLevel = catalog.groups
    .flatMap((group) => group.capabilities)
    .filter((capability) => capability.level === "admin" && effective.has(capability.id))
    .length;
  return { held: effective.size, adminLevel };
}

const PRESET_LABEL: Record<RoleEditorState["basePreset"], string> = {
  none: "nothing",
  viewer: "Viewer",
  responder: "Responder",
  editor: "Editor",
};

/** The save bar's lines: what saving does, first line shown. */
export function roleEditorSummary({
  mode,
  state,
  catalog,
}: {
  mode: RoleEditorMode;
  state: RoleEditorState;
  catalog: CapabilityCatalog;
}): string[] {
  const { held, adminLevel } = roleCapabilityCounts({ state, catalog });
  const trimmedName = state.name.trim();
  const capabilities = plural({ count: held, word: "capability", pluralWord: "capabilities" });
  const target = trimmedName === "" ? "this role" : `"${trimmedName}"`;
  const verb = mode === "edit" ? `Saves ${target}` : `Creates ${target}`;
  const lines = [
    `${verb} with ${capabilities}${adminLevel > 0 ? `, ${adminLevel} of them admin-level` : ""}.`,
    "You review the change before it is written.",
    state.basePreset === "none"
      ? "Starts with no capabilities."
      : `Based on ${PRESET_LABEL[state.basePreset]}.`,
  ];
  if (state.extraRules.length > 0) {
    lines.push(
      `Keeps ${plural({ count: state.extraRules.length, word: "extra access rule" })}.`,
    );
  }
  return lines;
}
