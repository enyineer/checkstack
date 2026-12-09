import { describe, expect, it } from "bun:test";
import { sortRolesForAssignment } from "./role-order.logic";

describe("sortRolesForAssignment", () => {
  it("lists presets from least to most access, then custom roles by name", () => {
    const roles = [
      { id: "zeta", name: "Zeta", kind: "custom" as const },
      { id: "admin", name: "Admin", kind: "preset" as const },
      { id: "viewer", name: "Viewer", kind: "preset" as const },
      { id: "alpha", name: "Alpha", kind: "custom" as const },
      { id: "editor", name: "Editor", kind: "preset" as const },
      { id: "responder", name: "Responder", kind: "preset" as const },
    ];
    expect(sortRolesForAssignment({ roles }).map((r) => r.id)).toEqual([
      "viewer",
      "responder",
      "editor",
      "admin",
      "alpha",
      "zeta",
    ]);
  });

  it("does not treat a custom role named like a preset as one", () => {
    const roles = [
      { id: "x", name: "Viewer", kind: "custom" as const },
      { id: "viewer", name: "Viewer", kind: "preset" as const },
    ];
    expect(sortRolesForAssignment({ roles }).map((r) => r.id)).toEqual(["viewer", "x"]);
  });
});
