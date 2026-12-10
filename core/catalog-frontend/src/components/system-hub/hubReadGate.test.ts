import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import { readRuleObjectType } from "./hubReadGate";

describe("readRuleObjectType", () => {
  it("keys team grants on pluginId.resource, matching the backend", () => {
    const rule = defineAccessRule({ pluginId: "incident" }, { resource: "incident", level: "read", description: "View incidents" });
    expect(String(readRuleObjectType({ rule }))).toBe("incident.incident");
  });
});
