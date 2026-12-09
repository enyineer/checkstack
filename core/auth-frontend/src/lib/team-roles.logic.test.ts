import { describe, expect, it } from "bun:test";
import {
  TEAM_ROLE_OPTIONS,
  highestTeamRole,
  offerableTeamRoles,
  roleCan,
  teamRoleLabel,
  teamRoleRank,
  teamRoleSummary,
} from "./team-roles.logic";

describe("team role options", () => {
  it("lists all four roles lowest to highest, each with a one-line summary", () => {
    expect(TEAM_ROLE_OPTIONS.map((o) => o.role)).toEqual([
      "viewer",
      "responder",
      "editor",
      "owner",
    ]);
    for (const option of TEAM_ROLE_OPTIONS) {
      expect(option.summary.length).toBeGreaterThan(10);
      expect(option.summary).not.toContain("\n");
      expect(option.summary).not.toContain("—");
    }
  });

  it("labels roles and falls back to the raw relation", () => {
    expect(teamRoleLabel({ role: "responder" })).toBe("Responder");
    expect(teamRoleLabel({ role: "creator" })).toBe("creator");
    expect(teamRoleSummary({ role: "owner" })).toContain("share");
    expect(teamRoleSummary({ role: "nope" })).toBe("");
  });

  it("offers Owner only to a caller who may share", () => {
    expect(
      offerableTeamRoles({ canShare: false }).map((o) => o.role),
    ).toEqual(["viewer", "responder", "editor"]);
    expect(
      offerableTeamRoles({ canShare: true }).map((o) => o.role),
    ).toEqual(["viewer", "responder", "editor", "owner"]);
  });

  it("keeps the role a read-only row already holds", () => {
    expect(
      offerableTeamRoles({ canShare: false, current: "owner" }).map(
        (o) => o.role,
      ),
    ).toContain("owner");
  });

  it("maps roles to actions the same way the backend does", () => {
    expect(roleCan({ role: "viewer", action: "operate" })).toBe(false);
    expect(roleCan({ role: "responder", action: "operate" })).toBe(true);
    expect(roleCan({ role: "responder", action: "manage" })).toBe(false);
    expect(roleCan({ role: "editor", action: "manage" })).toBe(true);
    expect(roleCan({ role: "editor", action: "share" })).toBe(false);
    expect(roleCan({ role: "owner", action: "share" })).toBe(true);
    expect(roleCan({ role: "creator", action: "read" })).toBe(false);
  });

  it("ranks and picks the highest role", () => {
    expect(teamRoleRank({ role: "owner" })).toBeGreaterThan(
      teamRoleRank({ role: "editor" }),
    );
    expect(highestTeamRole({ roles: ["viewer", "editor", "responder"] })).toBe(
      "editor",
    );
    expect(highestTeamRole({ roles: ["creator"] })).toBeUndefined();
    expect(highestTeamRole({ roles: [] })).toBeUndefined();
  });
});
