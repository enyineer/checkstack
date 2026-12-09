import { describe, expect, it } from "bun:test";
import { access } from "@checkstack/common";
import { readRuleObjectType } from "./hubReadGate";

describe("readRuleObjectType", () => {
  it("keys team grants on pluginId.resource, matching the backend", () => {
    const rule = access("incident", "read", "View incidents", {
      pluginId: "incident",
    });
    expect(String(readRuleObjectType({ rule }))).toBe("incident.incident");
  });
});
