import { describe, expect, it } from "bun:test";
import { notificationAccess } from "@checkstack/notification-common";
import {
  canManageTeamChannels,
  canViewTeamChannels,
  teamChannelCallerOf,
} from "./team-channel-access";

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

describe("canViewTeamChannels (read-only for members, behavioural drift guard)", () => {
  const view = (args: {
    caller: Parameters<typeof canViewTeamChannels>[0]["caller"];
    isManager?: boolean;
    isMember?: boolean;
    teamExists?: boolean;
  }) =>
    canViewTeamChannels({
      caller: args.caller,
      isManager: args.isManager ?? false,
      isMember: args.isMember ?? false,
      teamExists: args.teamExists ?? true,
    });
  it("a member who is not a manager may view", () => {
    expect(view({ caller: plain, isMember: true })).toBe("allowed");
  });
  it("a manager, an admin and a service may view", () => {
    expect(view({ caller: plain, isManager: true })).toBe("allowed");
    expect(view({ caller: admin })).toBe("allowed");
    expect(view({ caller: { kind: "service" } })).toBe("allowed");
  });
  it("someone outside the team may not", () => {
    expect(view({ caller: plain })).toBe("forbidden");
  });
  it("applications and anonymous callers may not, even as members", () => {
    expect(view({ caller: { kind: "other" }, isMember: true })).toBe("forbidden");
  });
  it("an unknown team is reported only to a caller who passed", () => {
    expect(view({ caller: plain, isMember: true, teamExists: false })).toBe("team-not-found");
    expect(view({ caller: plain, teamExists: false })).toBe("forbidden");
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
