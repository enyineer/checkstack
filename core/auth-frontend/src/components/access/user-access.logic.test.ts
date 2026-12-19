import { describe, expect, it } from "bun:test";
import {
  groupGrantsByType,
  summarizeUserAccess,
  teamRoleLabel,
  userTeamsState,
} from "./user-access.logic";
import { TEST_CATALOG, makeRole } from "./catalog.fixture";

const viewer = makeRole({
  id: "viewer",
  name: "Viewer",
  kind: "preset",
  capabilities: {
    added: [],
    removed: [],
    effective: ["catalog.viewSystems", "incident.view"],
  },
});
const oncall = makeRole({
  id: "oncall",
  name: "On-call",
  capabilities: {
    added: [],
    removed: [],
    effective: ["catalog.viewSystems", "incident.view", "incident.respond"],
  },
});
const admin = makeRole({ id: "admin", name: "Admin", kind: "preset" });

describe("summarizeUserAccess", () => {
  it("unions the effective capabilities of every role, naming the roles behind each", () => {
    const summary = summarizeUserAccess({
      roleIds: ["viewer", "oncall"],
      roles: [viewer, oncall, admin],
      catalog: TEST_CATALOG,
    });
    expect(summary.everything).toBe(false);
    expect(summary.totalCapabilities).toBe(3);
    const incidents = summary.groups.find((g) => g.pluginId === "incident")!;
    expect(incidents.capabilities.map((c) => [c.id, c.viaRoles])).toEqual([
      ["incident.view", ["Viewer", "On-call"]],
      ["incident.respond", ["On-call"]],
    ]);
  });

  it("says admins hold everything, from the Admin role alone", () => {
    const summary = summarizeUserAccess({
      roleIds: ["viewer", "admin"],
      roles: [viewer, admin],
      catalog: TEST_CATALOG,
    });
    expect(summary.everything).toBe(true);
    expect(summary.totalCapabilities).toBe(6);
    expect(summary.groups.every((g) => g.capabilities.every((c) => c.viaRoles[0] === "Admin"))).toBe(true);
  });

  it("reports roles it cannot find and an empty user", () => {
    const summary = summarizeUserAccess({
      roleIds: ["ghost"],
      roles: [viewer],
      catalog: TEST_CATALOG,
    });
    expect(summary.unknownRoleIds).toEqual(["ghost"]);
    expect(summary.groups).toEqual([]);
  });
});

describe("team grants", () => {
  it("labels team roles", () => {
    expect(teamRoleLabel({ relation: "responder" })).toBe("Responder");
    expect(teamRoleLabel({ relation: "weird" })).toBe("weird");
  });

  it("groups grants by type with systems first", () => {
    const groups = groupGrantsByType({
      grants: [
        { objectType: "incident.incident", objectId: "i1", relation: "viewer" },
        { objectType: "catalog.system", objectId: "s1", relation: "owner" },
        { objectType: "catalog.system", objectId: "s2", relation: "responder" },
      ],
    });
    expect(groups.map((g) => g.objectType)).toEqual(["catalog.system", "incident.incident"]);
    expect(groups[0]!.grants).toHaveLength(2);
  });
});

describe("userTeamsState", () => {
  it("is empty with no teams, or when the user is in none of them", () => {
    expect(userTeamsState({ teamIds: [], membership: {} })).toBe("empty");
    expect(
      userTeamsState({ teamIds: ["t1", "t2"], membership: { t1: false, t2: false } }),
    ).toBe("empty");
  });

  it("waits until every team has answered, then lists when one matches", () => {
    expect(userTeamsState({ teamIds: ["t1", "t2"], membership: { t1: false } })).toBe(
      "loading",
    );
    expect(
      userTeamsState({ teamIds: ["t1", "t2"], membership: { t1: false, t2: true } }),
    ).toBe("list");
  });
});
