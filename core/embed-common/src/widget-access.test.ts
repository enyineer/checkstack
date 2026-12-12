import { describe, expect, it } from "bun:test";

import { decideWidgetDataAccess } from "./index";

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
