import { describe, expect, it } from "bun:test";
import { notificationAccess } from "@checkstack/notification-common";
import { canManageTeamChannels, teamChannelCallerOf } from "./team-channel-access";

const admin = {
  kind: "user" as const,
  userId: "admin",
  accessRules: [notificationAccess.admin.qualifiedId],
};
const plain = { kind: "user" as const, userId: "u", accessRules: ["catalog.system.read"] };

describe("canManageTeamChannels (behavioural drift guard for the accessNote)", () => {
  it("a current manager of the team may", () => {
    expect(canManageTeamChannels({ caller: plain, isManager: true, teamExists: true })).toBe(
      "allowed",
    );
  });
  it("a member who is not a manager (no admin rule) may not", () => {
    expect(canManageTeamChannels({ caller: plain, isManager: false, teamExists: true })).toBe(
      "forbidden",
    );
  });
  it("a notification admin may, for any team", () => {
    expect(canManageTeamChannels({ caller: admin, isManager: false, teamExists: true })).toBe(
      "allowed",
    );
  });
  it("the wildcard rule counts as admin", () => {
    expect(
      canManageTeamChannels({
        caller: { kind: "user", userId: "root", accessRules: ["*"] },
        isManager: false,
        teamExists: true,
      }),
    ).toBe("allowed");
  });
  it("a service may", () => {
    expect(
      canManageTeamChannels({ caller: { kind: "service" }, isManager: false, teamExists: true }),
    ).toBe("allowed");
  });
  it("applications and anonymous callers may not", () => {
    expect(
      canManageTeamChannels({ caller: { kind: "other" }, isManager: true, teamExists: true }),
    ).toBe("forbidden");
  });
  it("an unknown team is reported only to a caller who passed", () => {
    expect(canManageTeamChannels({ caller: admin, isManager: false, teamExists: false })).toBe(
      "team-not-found",
    );
    expect(canManageTeamChannels({ caller: plain, isManager: false, teamExists: false })).toBe(
      "forbidden",
    );
  });
});

describe("teamChannelCallerOf", () => {
  it("maps context users", () => {
    expect(teamChannelCallerOf({ type: "service" })).toEqual({ kind: "service" });
    expect(teamChannelCallerOf({ type: "user", id: "u", accessRules: ["r"] })).toEqual({
      kind: "user",
      userId: "u",
      accessRules: ["r"],
    });
    expect(teamChannelCallerOf({ type: "application" })).toEqual({ kind: "other" });
    expect(teamChannelCallerOf(undefined)).toEqual({ kind: "other" });
  });
});
