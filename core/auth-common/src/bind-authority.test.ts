import { describe, expect, test } from "bun:test";
import { isApplicationBindable } from "./bind-authority";

/** Without teams, unless a test names them. */
const bindable = (
  args: Pick<
    Parameters<typeof isApplicationBindable>[0],
    "appAccessRules" | "callerAccessRules"
  > &
    Partial<Parameters<typeof isApplicationBindable>[0]>,
) => isApplicationBindable({ appTeamIds: [], callerTeamIds: [], ...args });

describe("isApplicationBindable", () => {
  test("admin caller (*) may bind any application", () => {
    expect(
      bindable({
        appAccessRules: ["incident.incident.manage", "notification.send"],
        callerAccessRules: ["*"],
      }),
    ).toBe(true);
    // even an app that itself holds `*`
    expect(
      bindable({
        appAccessRules: ["*"],
        callerAccessRules: ["*"],
      }),
    ).toBe(true);
  });

  test("non-admin caller cannot bind an app holding * (escalation)", () => {
    expect(
      bindable({
        appAccessRules: ["*"],
        callerAccessRules: ["incident.incident.manage"],
      }),
    ).toBe(false);
  });

  test("bindable when the app's rules are a subset of the caller's", () => {
    expect(
      bindable({
        appAccessRules: ["notification.send"],
        callerAccessRules: ["notification.send", "incident.incident.manage"],
      }),
    ).toBe(true);
  });

  test("not bindable when the app holds a rule the caller lacks (escalation)", () => {
    expect(
      bindable({
        appAccessRules: ["notification.send", "catalog.system.manage"],
        callerAccessRules: ["notification.send"],
      }),
    ).toBe(false);
  });

  test("an app with no rules is bindable by anyone", () => {
    expect(
      bindable({ appAccessRules: [], callerAccessRules: [] }),
    ).toBe(true);
  });
});

describe("isApplicationBindable - level implication", () => {
  test("a caller holding x.manage may bind an app holding x.read and x.operate", () => {
    expect(
      bindable({
        appAccessRules: ["a.thing.read", "a.thing.operate"],
        callerAccessRules: ["a.thing.manage"],
      }),
    ).toBe(true);
  });

  test("a caller holding only x.read may not bind an app holding x.manage", () => {
    expect(
      bindable({
        appAccessRules: ["a.thing.manage"],
        callerAccessRules: ["a.thing.read"],
      }),
    ).toBe(false);
  });
});

describe("isApplicationBindable - teams", () => {
  const rules = { appAccessRules: ["a.thing.read"], callerAccessRules: ["a.thing.read"] };
  test("needs the caller to be in every team of the application", () => {
    expect(bindable({ ...rules, appTeamIds: ["t1"], callerTeamIds: ["t1", "t2"] })).toBe(true);
    expect(bindable({ ...rules, appTeamIds: ["t1", "t3"], callerTeamIds: ["t1"] })).toBe(false);
    expect(bindable({ ...rules, appTeamIds: ["t1"], callerTeamIds: [] })).toBe(false);
  });
  test("an administrator may bind it whatever its teams", () => {
    expect(
      bindable({ ...rules, callerAccessRules: ["*"], appTeamIds: ["t1"], callerTeamIds: [] }),
    ).toBe(true);
  });
});
