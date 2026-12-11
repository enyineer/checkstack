import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  assertCallerHoldsRules,
  assertMayRemoveRoles,
  mayActAsUser,
  rulesNotHeldByCaller,
} from "./delegation";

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
    expect(mayActAsUser({ caller: user(["*"]), targetRules: ["*"] })).toBe(true);
  });

  it("a trusted service may act on anyone", () => {
    expect(mayActAsUser({ caller: service, targetRules: ["*"] })).toBe(true);
  });

  it("a delegated user manager may NOT act on an administrator", () => {
    expect(mayActAsUser({ caller: delegated, targetRules: ["*"] })).toBe(false);
  });

  it("a delegated user manager may NOT act on a user holding rules they lack", () => {
    expect(
      mayActAsUser({
        caller: delegated,
        targetRules: ["catalog.system.read", "catalog.system.manage"],
      }),
    ).toBe(false);
  });

  it("a delegated user manager may act on a user with a subset of their rules", () => {
    expect(
      mayActAsUser({ caller: delegated, targetRules: ["catalog.system.read"] }),
    ).toBe(true);
    expect(mayActAsUser({ caller: delegated, targetRules: [] })).toBe(true);
  });

  it("an API application is held to the same subset rule", () => {
    expect(mayActAsUser({ caller: application, targetRules: ["*"] })).toBe(false);
    expect(mayActAsUser({ caller: application, targetRules: [] })).toBe(true);
  });

  it("an anonymous caller may act on nobody", () => {
    expect(mayActAsUser({ caller: undefined, targetRules: [] })).toBe(false);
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
