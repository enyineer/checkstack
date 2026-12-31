import { describe, expect, it } from "bun:test";
import { inheritedRoles, mergeStreamRoles } from "./inherited-grants";

describe("inheritedRoles", () => {
  it("gives a team the LOWEST role it holds when it has a role on every linked system", () => {
    const roles = inheritedRoles({
      perSystem: [
        [{ teamId: "t1", relation: "editor" }],
        [{ teamId: "t1", relation: "viewer" }],
      ],
    });
    expect(roles.get("t1")).toBe("viewer");
  });

  it("gives a team that covers only SOME systems the Viewer role", () => {
    const roles = inheritedRoles({
      perSystem: [
        [{ teamId: "t1", relation: "editor" }],
        [{ teamId: "t2", relation: "editor" }],
      ],
    });
    expect(roles.get("t1")).toBe("viewer");
    expect(roles.get("t2")).toBe("viewer");
  });

  it("treats a system owner as editor and keeps editor across all systems", () => {
    const roles = inheritedRoles({
      perSystem: [
        [{ teamId: "t1", relation: "owner" }],
        [{ teamId: "t1", relation: "editor" }],
      ],
    });
    expect(roles.get("t1")).toBe("editor");
  });

  it("returns nothing for a stream with no linked systems", () => {
    expect(inheritedRoles({ perSystem: [] }).size).toBe(0);
  });
});

describe("mergeStreamRoles", () => {
  it("keeps the higher role per team and never downgrades a direct owner", () => {
    const merged = mergeStreamRoles({
      direct: [
        { teamId: "own", relation: "owner" },
        { teamId: "v", relation: "viewer" },
      ],
      inherited: new Map([
        ["own", "viewer"],
        ["v", "editor"],
        ["new", "viewer"],
      ]),
    });
    const byTeam = Object.fromEntries(merged.map((g) => [g.teamId, g.relation]));
    expect(byTeam).toEqual({ own: "owner", v: "editor", new: "viewer" });
  });
});
