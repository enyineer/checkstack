import { describe, expect, it } from "bun:test";
import {
  applyBasePreset,
  roleEditorStatesEqual,
  seedRoleEditorState,
  toCapabilityDraft,
  validateRoleName,
} from "./role-draft.logic";
import { TEST_CATALOG, makeRole } from "./catalog.fixture";

describe("seedRoleEditorState", () => {
  it("starts blank for a new role", () => {
    const state = seedRoleEditorState({ catalog: TEST_CATALOG, mode: "create" });
    expect(state.basePreset).toBe("none");
    expect(state.selected.size).toBe(0);
    expect(state.name).toBe("");
  });

  it("opens a custom role as (base + added) - removed", () => {
    const role = makeRole({
      id: "oncall",
      name: "On-call",
      basePreset: "viewer",
      capabilities: {
        added: ["incident.respond"],
        removed: ["healthcheck.viewStatus"],
        effective: [],
      },
      extraRules: ["foo.bar.read"],
    });
    const state = seedRoleEditorState({ role, catalog: TEST_CATALOG, mode: "edit" });
    expect([...state.selected].toSorted()).toEqual([
      "catalog.viewSystems",
      "incident.respond",
      "incident.view",
    ]);
    expect(state.extraRules).toEqual(["foo.bar.read"]);
    expect(state.name).toBe("On-call");
  });

  it("names a duplicate and starts a built-in preset as its own base", () => {
    const role = makeRole({ id: "responder", name: "Responder", kind: "preset" });
    const state = seedRoleEditorState({ role, catalog: TEST_CATALOG, mode: "clone" });
    expect(state.name).toBe("Responder (copy)");
    expect(state.basePreset).toBe("responder");
    expect(state.selected.has("incident.respond")).toBe(true);
    // Saved as-is, the copy has no added or removed capability.
    const draft = toCapabilityDraft({ state, catalog: TEST_CATALOG });
    expect(draft.addedCapabilities).toEqual([]);
    expect(draft.removedCapabilities).toEqual([]);
  });

  it("duplicates Admin as Editor plus every other capability", () => {
    const role = makeRole({ id: "admin", name: "Admin", kind: "preset" });
    const state = seedRoleEditorState({ role, catalog: TEST_CATALOG, mode: "clone" });
    expect(state.basePreset).toBe("editor");
    expect(state.selected.size).toBe(6);
    const draft = toCapabilityDraft({ state, catalog: TEST_CATALOG });
    expect(draft.addedCapabilities).toEqual(["incident.manage"]);
  });
});

describe("applyBasePreset", () => {
  it("replaces the preset but keeps what was added on top", () => {
    const state = seedRoleEditorState({
      role: makeRole({
        id: "x",
        name: "X",
        basePreset: "viewer",
        capabilities: { added: ["incident.manage"], removed: ["incident.view"], effective: [] },
      }),
      catalog: TEST_CATALOG,
      mode: "edit",
    });
    const next = applyBasePreset({ state, basePreset: "responder", catalog: TEST_CATALOG });
    expect(next.basePreset).toBe("responder");
    expect([...next.selected].toSorted()).toEqual([
      "catalog.viewSystems",
      "healthcheck.viewStatus",
      "incident.manage",
      "incident.respond",
      "incident.view",
    ]);
  });

  it("starting from none leaves only the additions", () => {
    const state = seedRoleEditorState({ catalog: TEST_CATALOG, mode: "create" });
    const viewer = applyBasePreset({ state, basePreset: "viewer", catalog: TEST_CATALOG });
    expect(viewer.selected.size).toBe(3);
    const none = applyBasePreset({ state: viewer, basePreset: "none", catalog: TEST_CATALOG });
    expect(none.selected.size).toBe(0);
  });
});

describe("toCapabilityDraft", () => {
  it("expresses the selection as added and removed relative to the base", () => {
    const state = {
      ...seedRoleEditorState({ catalog: TEST_CATALOG, mode: "create" }),
      basePreset: "viewer" as const,
      selected: new Set(["catalog.viewSystems", "incident.view", "incident.respond"]),
      extraRules: ["z.rule", "a.rule"],
    };
    expect(toCapabilityDraft({ state, catalog: TEST_CATALOG })).toEqual({
      basePreset: "viewer",
      addedCapabilities: ["incident.respond"],
      removedCapabilities: ["healthcheck.viewStatus"],
      extraRules: ["a.rule", "z.rule"],
    });
  });
});

describe("validateRoleName and equality", () => {
  it("requires a trimmed name of at most 100 characters", () => {
    expect(validateRoleName({ name: "  " })).toBeDefined();
    expect(validateRoleName({ name: "ok" })).toBeUndefined();
    expect(validateRoleName({ name: "x".repeat(101) })).toBeDefined();
  });

  it("compares states by value", () => {
    const a = seedRoleEditorState({ catalog: TEST_CATALOG, mode: "create" });
    expect(roleEditorStatesEqual({ a, b: { ...a, selected: new Set() } })).toBe(true);
    expect(
      roleEditorStatesEqual({ a, b: { ...a, selected: new Set(["incident.view"]) } }),
    ).toBe(false);
  });
});
