import { describe, expect, it } from "bun:test";
import {
  isRoleDraftDirty,
  resolveRoleEditorTarget,
  roleCapabilityCounts,
  roleEditorIssues,
  roleEditorSummary,
} from "./role-editor.logic";
import { seedRoleEditorState } from "./role-draft.logic";
import { TEST_CATALOG, makeRole } from "./catalog.fixture";

const oncall = makeRole({
  id: "oncall",
  name: "On-call",
  basePreset: "viewer",
  capabilities: { added: ["incident.respond"], removed: [], effective: [] },
});
const viewer = makeRole({ id: "viewer", name: "Viewer", kind: "preset" });
const anonymous = makeRole({ id: "anonymous", name: "Anonymous", kind: "anonymous" });
const roles = [oncall, viewer, anonymous];

describe("resolveRoleEditorTarget", () => {
  it("opens a blank role on the create route", () => {
    expect(resolveRoleEditorTarget({ roles })).toEqual({ kind: "ready", mode: "create" });
  });

  it("duplicates the role named by ?from=, presets included", () => {
    expect(resolveRoleEditorTarget({ fromRoleId: "viewer", roles })).toEqual({
      kind: "ready",
      mode: "clone",
      role: viewer,
    });
  });

  it("edits a custom role", () => {
    expect(resolveRoleEditorTarget({ roleId: "oncall", roles })).toEqual({
      kind: "ready",
      mode: "edit",
      role: oncall,
    });
  });

  it("keeps presets and the guest role read-only", () => {
    expect(resolveRoleEditorTarget({ roleId: "viewer", roles }).kind).toBe("read-only");
    expect(resolveRoleEditorTarget({ roleId: "anonymous", roles }).kind).toBe("read-only");
  });

  it("reports an unknown role instead of opening an empty form", () => {
    expect(resolveRoleEditorTarget({ roleId: "gone", roles })).toEqual({ kind: "not-found" });
    expect(resolveRoleEditorTarget({ fromRoleId: "gone", roles })).toEqual({ kind: "not-found" });
  });
});

describe("roleEditorIssues", () => {
  it("blocks a save without a name, anchored on the name field", () => {
    expect(roleEditorIssues({ state: { name: "  " } })).toEqual([
      { section: "basics", anchor: "role-name", message: "Enter a name." },
    ]);
  });

  it("has no blocker for a named role", () => {
    expect(roleEditorIssues({ state: { name: "On-call" } })).toEqual([]);
  });
});

describe("isRoleDraftDirty", () => {
  const initial = seedRoleEditorState({ role: oncall, catalog: TEST_CATALOG, mode: "edit" });

  it("is clean as opened", () => {
    expect(isRoleDraftDirty({ state: { ...initial, selected: new Set(initial.selected) }, initial })).toBe(false);
  });

  it("notices a ticked capability, a renamed role and a new rule", () => {
    expect(
      isRoleDraftDirty({
        state: { ...initial, selected: new Set([...initial.selected, "incident.manage"]) },
        initial,
      }),
    ).toBe(true);
    expect(isRoleDraftDirty({ state: { ...initial, name: "On call" }, initial })).toBe(true);
    expect(isRoleDraftDirty({ state: { ...initial, extraRules: ["foo.bar.read"] }, initial })).toBe(true);
  });
});

describe("roleEditorSummary", () => {
  it("says what the save creates, including admin-level capabilities", () => {
    const state = {
      ...seedRoleEditorState({ catalog: TEST_CATALOG, mode: "create" }),
      name: "Incident lead",
      basePreset: "responder" as const,
      selected: new Set(["incident.manage"]),
      extraRules: ["foo.bar.read"],
    };
    expect(roleCapabilityCounts({ state, catalog: TEST_CATALOG })).toEqual({ held: 4, adminLevel: 1 });
    expect(roleEditorSummary({ state, catalog: TEST_CATALOG })).toEqual([
      "4 selected, 1 with administrator rights",
      "1 detailed permission",
      "You see what changes before it is saved.",
    ]);
  });

  it("says that an empty role allows nothing", () => {
    const state = seedRoleEditorState({ catalog: TEST_CATALOG, mode: "create" });
    expect(roleEditorSummary({ state, catalog: TEST_CATALOG })[0]).toBe(
      "This role does not allow anything yet.",
    );
  });
});
