import { describe, expect, it } from "bun:test";
import { isQualifiedRuleGranted } from "./rule-grant";

describe("isQualifiedRuleGranted", () => {
  it("grants everything to the wildcard and the exact rule", () => {
    expect(isQualifiedRuleGranted({ granted: ["*"], ruleId: "incident.incident.read" })).toBe(true);
    expect(
      isQualifiedRuleGranted({
        granted: ["incident.incident.read"],
        ruleId: "incident.incident.read",
      }),
    ).toBe(true);
  });

  it("lets a manage rule satisfy its read sibling, but not the reverse", () => {
    expect(
      isQualifiedRuleGranted({
        granted: ["incident.incident.manage"],
        ruleId: "incident.incident.read",
      }),
    ).toBe(true);
    expect(
      isQualifiedRuleGranted({
        granted: ["incident.incident.read"],
        ruleId: "incident.incident.manage",
      }),
    ).toBe(false);
  });

  it("never lets another plugin's rule satisfy it", () => {
    expect(
      isQualifiedRuleGranted({ granted: ["slo.incident.read"], ruleId: "incident.incident.read" }),
    ).toBe(false);
    expect(isQualifiedRuleGranted({ granted: [], ruleId: "healthcheck.status" })).toBe(false);
  });

  it("honours level implication: operate and manage imply read, read does not imply manage", () => {
    expect(
      isQualifiedRuleGranted({ granted: ["incident.incident.operate"], ruleId: "incident.incident.read" }),
    ).toBe(true);
    expect(
      isQualifiedRuleGranted({ granted: ["incident.incident.manage"], ruleId: "incident.incident.operate" }),
    ).toBe(true);
    expect(
      isQualifiedRuleGranted({ granted: ["incident.incident.read"], ruleId: "incident.incident.operate" }),
    ).toBe(false);
  });
});
