import { describe, expect, it } from "bun:test";
import { resolvableResourceIds } from "./resource-name-scope";

const grants = [
  { objectId: "sys-a", teams: [{ teamId: "team-1" }] },
  { objectId: "sys-b", teams: [{ teamId: "team-2" }] },
  { objectId: "sys-c", teams: [] },
];

describe("resolvableResourceIds", () => {
  it("a global teams.read holder resolves every requested id", () => {
    expect(
      resolvableResourceIds({
        requestedIds: ["sys-a", "sys-b", "sys-c", "sys-a"],
        grantsByObject: grants,
        callerTeamIds: new Set(),
        hasGlobalTeamsRead: true,
      }),
    ).toEqual(["sys-a", "sys-b", "sys-c"]);
  });

  it("a team member/manager only resolves ids granted to their teams", () => {
    expect(
      resolvableResourceIds({
        requestedIds: ["sys-a", "sys-b", "sys-c"],
        grantsByObject: grants,
        callerTeamIds: new Set(["team-1"]),
        hasGlobalTeamsRead: false,
      }),
    ).toEqual(["sys-a"]);
  });

  it("a caller in no team resolves nothing", () => {
    expect(
      resolvableResourceIds({
        requestedIds: ["sys-a"],
        grantsByObject: grants,
        callerTeamIds: new Set(),
        hasGlobalTeamsRead: false,
      }),
    ).toEqual([]);
  });
});
