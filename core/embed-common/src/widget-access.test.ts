import { describe, expect, it } from "bun:test";

import {
  decideInstanceWidgetAccess,
  decideViewerWidgetAccess,
  decideWidgetDataAccess,
} from "./index";
import { INSTANCE_SYSTEM_CAP } from "./widget-access";

describe("decideWidgetDataAccess", () => {
  const bound = ["sys_1", "sys_2", "sys_3"];

  it("allows a global reader to see every bound system", () => {
    const decision = decideWidgetDataAccess({
      widgetSystemIds: bound,
      readableSystemIds: bound,
    });
    expect(decision).toEqual({
      allowed: true,
      systemIds: bound,
      hiddenCount: 0,
    });
  });

  it("allows a team-grant holder only the systems they can read", () => {
    const decision = decideWidgetDataAccess({
      widgetSystemIds: bound,
      readableSystemIds: ["sys_2"],
    });
    expect(decision).toEqual({
      allowed: true,
      systemIds: ["sys_2"],
      hiddenCount: 2,
    });
  });

  it("denies a viewer who can read none of the bound systems", () => {
    const decision = decideWidgetDataAccess({
      widgetSystemIds: bound,
      readableSystemIds: [],
    });
    expect(decision).toEqual({ allowed: false, reason: "no-readable-system" });
  });

  it("denies a widget that binds to no system", () => {
    const decision = decideWidgetDataAccess({
      widgetSystemIds: [],
      readableSystemIds: bound,
    });
    expect(decision).toEqual({ allowed: false, reason: "not-linked" });
  });

  it("de-duplicates bound systems in binding order", () => {
    const decision = decideWidgetDataAccess({
      widgetSystemIds: ["sys_1", "sys_1", "sys_2"],
      readableSystemIds: bound,
    });
    expect(decision).toEqual({
      allowed: true,
      systemIds: ["sys_1", "sys_2"],
      hiddenCount: 0,
    });
  });
});

describe("decideInstanceWidgetAccess", () => {
  const all = ["sys_1", "sys_2", "sys_3"];

  it("global-rule holder: resolves over every readable system", () => {
    expect(
      decideInstanceWidgetAccess({ readableSystemIds: all, filteredSystemIds: all }),
    ).toEqual({ allowed: true, systemIds: all, truncatedSystems: false });
  });

  it("team-grant holder: resolves only over the systems they can read", () => {
    // The provider read the catalog AS the caller, so only sys_2 is readable.
    expect(
      decideInstanceWidgetAccess({
        readableSystemIds: ["sys_2"],
        filteredSystemIds: ["sys_2"],
      }),
    ).toEqual({ allowed: true, systemIds: ["sys_2"], truncatedSystems: false });
  });

  it("never widens: a filtered id the caller cannot read is dropped", () => {
    expect(
      decideInstanceWidgetAccess({
        readableSystemIds: ["sys_2"],
        filteredSystemIds: ["sys_1", "sys_2", "sys_3"],
      }),
    ).toEqual({ allowed: true, systemIds: ["sys_2"], truncatedSystems: false });
  });

  it("neither: a caller who may read no system is denied, not shown empty", () => {
    expect(
      decideInstanceWidgetAccess({ readableSystemIds: [], filteredSystemIds: all }),
    ).toEqual({ allowed: false, reason: "no-readable-system" });
  });

  it("service caller: has no viewer scope, so the provider returns nothing and it is denied", () => {
    expect(
      decideInstanceWidgetAccess({ readableSystemIds: [], filteredSystemIds: [] }),
    ).toEqual({ allowed: false, reason: "no-readable-system" });
  });

  it("a filter that matches nothing is an honest empty result, not a denial", () => {
    expect(
      decideInstanceWidgetAccess({ readableSystemIds: all, filteredSystemIds: [] }),
    ).toEqual({ allowed: true, systemIds: [], truncatedSystems: false });
  });

  it("caps the resolved systems and flags the cut", () => {
    const many = Array.from({ length: INSTANCE_SYSTEM_CAP + 5 }, (_, i) => `s${i}`);
    const decision = decideInstanceWidgetAccess({
      readableSystemIds: many,
      filteredSystemIds: many,
    });
    expect(decision.allowed && decision.systemIds.length).toBe(INSTANCE_SYSTEM_CAP);
    expect(decision.allowed && decision.truncatedSystems).toBe(true);
  });
});

describe("decideViewerWidgetAccess", () => {
  it("allows a user and an application, with or without any system", () => {
    for (const principalType of ["user", "application"] as const) {
      expect(decideViewerWidgetAccess({ principalType })).toEqual({ allowed: true });
    }
  });

  it("denies a service and an anonymous caller", () => {
    for (const principalType of ["service", undefined] as const) {
      expect(decideViewerWidgetAccess({ principalType })).toEqual({
        allowed: false,
        reason: "not-signed-in",
      });
    }
  });
});
