import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import { hubReadVerdict, readRuleObjectType } from "./hubReadGate";

describe("readRuleObjectType", () => {
  it("keys team grants on pluginId.resource, matching the backend", () => {
    const rule = defineAccessRule({ pluginId: "incident" }, { resource: "incident", level: "read", description: "View incidents" });
    expect(String(readRuleObjectType({ rule }))).toBe("incident.incident");
  });
});

describe("hubReadVerdict", () => {
  const denied = { allowed: false, loading: false };
  const system = (over: Partial<{ loading: boolean; hasGlobal: boolean; canAccess: boolean }>) => ({
    loading: false,
    hasGlobal: false,
    canAccess: false,
    ...over,
  });

  it("lets in a holder of the feature's rule", () => {
    expect(hubReadVerdict({ feature: { allowed: true, loading: false }, system: null }).allowed).toBe(true);
  });

  it("lets in a team that owns this system without the feature's rule (attached things inherit read)", () => {
    expect(hubReadVerdict({ feature: denied, system: system({ canAccess: true }) })).toEqual({
      allowed: true,
      loading: false,
    });
  });

  it("does not let in a global catalog reader who lacks the feature's rule", () => {
    expect(
      hubReadVerdict({ feature: denied, system: system({ hasGlobal: true, canAccess: true }) }).allowed,
    ).toBe(false);
  });

  it("denies a caller with neither, and stays loading while either verdict resolves", () => {
    expect(hubReadVerdict({ feature: denied, system: system({}) })).toEqual(denied);
    expect(hubReadVerdict({ feature: denied, system: system({ loading: true }) }).loading).toBe(true);
    expect(hubReadVerdict({ feature: denied, system: null })).toEqual(denied);
  });
});
