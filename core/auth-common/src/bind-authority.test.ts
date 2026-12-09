import { describe, expect, test } from "bun:test";
import { isApplicationBindable } from "./bind-authority";

describe("isApplicationBindable", () => {
  test("admin caller (*) may bind any application", () => {
    expect(
      isApplicationBindable({
        appAccessRules: ["incident.incident.manage", "notification.send"],
        callerAccessRules: ["*"],
      }),
    ).toBe(true);
    // even an app that itself holds `*`
    expect(
      isApplicationBindable({
        appAccessRules: ["*"],
        callerAccessRules: ["*"],
      }),
    ).toBe(true);
  });

  test("non-admin caller cannot bind an app holding * (escalation)", () => {
    expect(
      isApplicationBindable({
        appAccessRules: ["*"],
        callerAccessRules: ["incident.incident.manage"],
      }),
    ).toBe(false);
  });

  test("bindable when the app's rules are a subset of the caller's", () => {
    expect(
      isApplicationBindable({
        appAccessRules: ["notification.send"],
        callerAccessRules: ["notification.send", "incident.incident.manage"],
      }),
    ).toBe(true);
  });

  test("not bindable when the app holds a rule the caller lacks (escalation)", () => {
    expect(
      isApplicationBindable({
        appAccessRules: ["notification.send", "catalog.system.manage"],
        callerAccessRules: ["notification.send"],
      }),
    ).toBe(false);
  });

  test("an app with no rules is bindable by anyone", () => {
    expect(
      isApplicationBindable({ appAccessRules: [], callerAccessRules: [] }),
    ).toBe(true);
  });
});

describe("isApplicationBindable - level implication", () => {
  test("a caller holding x.manage may bind an app holding x.read and x.operate", () => {
    expect(
      isApplicationBindable({
        appAccessRules: ["a.thing.read", "a.thing.operate"],
        callerAccessRules: ["a.thing.manage"],
      }),
    ).toBe(true);
  });

  test("a caller holding only x.read may not bind an app holding x.manage", () => {
    expect(
      isApplicationBindable({
        appAccessRules: ["a.thing.manage"],
        callerAccessRules: ["a.thing.read"],
      }),
    ).toBe(false);
  });
});
