import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  assertCallerHoldsRules,
  assertMayRemoveRoles,
  mayActAsUser,
  NO_TEAM_AUTHORITY,
  rulesNotHeldByCaller,
  teamsNotHeldByCaller,
} from "./delegation";

import type { decideLinkRequests } from "./account-linking-store";

const NO_TEAMS = {
  callerTeams: NO_TEAM_AUTHORITY,
  targetTeams: NO_TEAM_AUTHORITY,
};

const user = (accessRules: string[]): AuthUser =>
  ({ type: "user", id: "caller", accessRules, roles: [] }) as AuthUser;
const service: AuthUser = { type: "service", pluginId: "x" } as AuthUser;

describe("rulesNotHeldByCaller", () => {
  it("a * caller holds everything", () => {
    expect(rulesNotHeldByCaller({ callerRules: ["*"], rules: ["*", "a.b"] })).toEqual([]);
  });

  it("a non-* caller can never hand out *", () => {
    expect(
      rulesNotHeldByCaller({ callerRules: ["a.b"], rules: ["*"] }),
    ).toEqual(["*"]);
  });

  it("reports exactly the rules the caller lacks", () => {
    expect(
      rulesNotHeldByCaller({
        callerRules: ["a.read", "b.read"],
        rules: ["a.read", "c.manage", "c.manage"],
      }),
    ).toEqual(["c.manage"]);
  });

  it("a subset is allowed", () => {
    expect(
      rulesNotHeldByCaller({ callerRules: ["a", "b"], rules: ["a"] }),
    ).toEqual([]);
  });
});

describe("assertCallerHoldsRules", () => {
  it("allows a global (*) holder", () => {
    expect(() =>
      assertCallerHoldsRules({ caller: user(["*"]), rules: ["*"], action: "x" }),
    ).not.toThrow();
  });

  it("allows a delegated caller granting a subset of their rules", () => {
    expect(() =>
      assertCallerHoldsRules({
        caller: user(["auth.roles.manage", "catalog.system.read"]),
        rules: ["catalog.system.read"],
        action: "x",
      }),
    ).not.toThrow();
  });

  it("denies a delegated caller granting a rule they lack", () => {
    expect(() =>
      assertCallerHoldsRules({
        caller: user(["auth.roles.manage"]),
        rules: ["auth.users.manage"],
        action: "assign these roles",
      }),
    ).toThrow("auth.users.manage");
  });

  it("denies a caller with no rules at all", () => {
    expect(() =>
      assertCallerHoldsRules({ caller: undefined, rules: ["a"], action: "x" }),
    ).toThrow();
  });

  it("does not restrict trusted services", () => {
    expect(() =>
      assertCallerHoldsRules({ caller: service, rules: ["*"], action: "x" }),
    ).not.toThrow();
  });
});

describe("assertMayRemoveRoles", () => {
  it("denies a delegated caller removing admin from an admin", () => {
    expect(() =>
      assertMayRemoveRoles({
        caller: user(["auth.users.manage"]),
        currentRoleIds: ["admin", "users"],
        nextRoleIds: ["users"],
      }),
    ).toThrow("admin role");
  });

  it("allows a * caller to remove admin", () => {
    expect(() =>
      assertMayRemoveRoles({
        caller: user(["*"]),
        currentRoleIds: ["admin"],
        nextRoleIds: [],
      }),
    ).not.toThrow();
  });

  it("allows a delegated caller to edit an admin's other roles while keeping admin", () => {
    expect(() =>
      assertMayRemoveRoles({
        caller: user(["auth.users.manage"]),
        currentRoleIds: ["admin", "users", "ops"],
        nextRoleIds: ["admin", "users"],
      }),
    ).not.toThrow();
  });

  it("allows removing non-admin roles", () => {
    expect(() =>
      assertMayRemoveRoles({
        caller: user(["auth.users.manage"]),
        currentRoleIds: ["users", "ops"],
        nextRoleIds: ["users"],
      }),
    ).not.toThrow();
  });
});

describe("mayActAsUser (link approval / email vouching delegation guard)", () => {
  const delegated = user(["auth.users.manage", "catalog.system.read"]);
  const application: AuthUser = {
    type: "application",
    id: "app",
    name: "App",
    accessRules: ["auth.users.manage"],
  };

  it("a * administrator may act on an administrator", () => {
    expect(mayActAsUser({ caller: user(["*"]), targetRules: ["*"], ...NO_TEAMS })).toBe(true);
  });

  it("a trusted service may act on anyone", () => {
    expect(mayActAsUser({ caller: service, targetRules: ["*"], ...NO_TEAMS })).toBe(true);
  });

  it("a delegated user manager may NOT act on an administrator", () => {
    expect(mayActAsUser({ caller: delegated, targetRules: ["*"], ...NO_TEAMS })).toBe(false);
  });

  it("a delegated user manager may NOT act on a user holding rules they lack", () => {
    expect(
      mayActAsUser({ caller: delegated, targetRules: ["catalog.system.read", "catalog.system.manage"], ...NO_TEAMS }),
    ).toBe(false);
  });

  it("a delegated user manager may act on a user with a subset of their rules", () => {
    expect(
      mayActAsUser({ caller: delegated, targetRules: ["catalog.system.read"], ...NO_TEAMS }),
    ).toBe(true);
    expect(mayActAsUser({ caller: delegated, targetRules: [], ...NO_TEAMS })).toBe(true);
  });

  it("an API application is held to the same subset rule", () => {
    expect(mayActAsUser({ caller: application, targetRules: ["*"], ...NO_TEAMS })).toBe(false);
    expect(mayActAsUser({ caller: application, targetRules: [], ...NO_TEAMS })).toBe(true);
  });

  it("an anonymous caller may act on nobody", () => {
    expect(mayActAsUser({ caller: undefined, targetRules: [], ...NO_TEAMS })).toBe(false);
  });
});

describe("rulesNotHeldByCaller - level implication", () => {
  it("a caller holding x.manage holds x.read and x.operate", () => {
    expect(
      rulesNotHeldByCaller({
        callerRules: ["a.thing.manage"],
        rules: ["a.thing.read", "a.thing.operate"],
      }),
    ).toEqual([]);
  });

  it("a caller holding x.read does not hold x.manage", () => {
    expect(
      rulesNotHeldByCaller({
        callerRules: ["a.thing.read"],
        rules: ["a.thing.manage"],
      }),
    ).toEqual(["a.thing.manage"]);
  });
});

describe("mayActAsUser - team authority of the target (M3)", () => {
  const delegated = user(["auth.users.manage"]);
  const payments = { memberOf: ["payments"], manages: ["payments"] };

  it("a delegated user manager may NOT act on a team owner/manager they are not part of", () => {
    // The exploit: T has default roles but owns and manages "Payments".
    expect(
      mayActAsUser({
        caller: delegated,
        callerTeams: NO_TEAM_AUTHORITY,
        targetRules: [],
        targetTeams: payments,
      }),
    ).toBe(false);
  });

  it("a plain team membership the caller lacks is refused too", () => {
    expect(
      mayActAsUser({
        caller: delegated,
        callerTeams: { memberOf: ["ops"], manages: [] },
        targetRules: [],
        targetTeams: { memberOf: ["payments"], manages: [] },
      }),
    ).toBe(false);
  });

  it("a caller who is a member may act on a fellow member, not on its manager", () => {
    const callerTeams = { memberOf: ["payments"], manages: [] };
    expect(
      mayActAsUser({
        caller: delegated,
        callerTeams,
        targetRules: [],
        targetTeams: { memberOf: ["payments"], manages: [] },
      }),
    ).toBe(true);
    expect(
      mayActAsUser({
        caller: delegated,
        callerTeams,
        targetRules: [],
        targetTeams: payments,
      }),
    ).toBe(false);
  });

  it("a caller who manages the team holds both its membership and its management", () => {
    expect(
      mayActAsUser({
        caller: delegated,
        callerTeams: { memberOf: [], manages: ["payments"] },
        targetRules: [],
        targetTeams: payments,
      }),
    ).toBe(true);
  });

  it("an API application holds no team authority", () => {
    const application: AuthUser = {
      type: "application",
      id: "app",
      name: "App",
      accessRules: ["auth.users.manage"],
    };
    expect(
      mayActAsUser({
        caller: application,
        callerTeams: NO_TEAM_AUTHORITY,
        targetRules: [],
        targetTeams: { memberOf: ["payments"], manages: [] },
      }),
    ).toBe(false);
  });

  it("a * administrator and a trusted service may act on any team member", () => {
    for (const caller of [user(["*"]), service]) {
      expect(
        mayActAsUser({
          caller,
          callerTeams: NO_TEAM_AUTHORITY,
          targetRules: [],
          targetTeams: payments,
        }),
      ).toBe(true);
    }
  });

  it("decideLinkRequests cannot be called without the delegation check (type-level)", () => {
    type Args = Parameters<typeof decideLinkRequests>[0];
    // @ts-expect-error `mayApproveForTarget` is required: no fail-open default.
    const missing: Args = {
      db: {} as Args["db"],
      ids: [],
      decision: "approve",
      actorId: "a",
    };
    expect(missing.ids).toEqual([]);
  });

  it("teamsNotHeldByCaller reports exactly the missing teams", () => {
    expect(
      teamsNotHeldByCaller({
        caller: { memberOf: ["a"], manages: ["b"] },
        target: { memberOf: ["a", "b", "c"], manages: ["a", "b"] },
      }),
    ).toEqual({ memberOf: ["c"], manages: ["a"] });
  });
});
