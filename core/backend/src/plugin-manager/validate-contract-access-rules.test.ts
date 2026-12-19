import { describe, expect, it } from "bun:test";
import type { AnyContractRouter } from "@orpc/contract";
import { validateContractAccessRules } from "./plugin-loader";

/** A contract with one procedure guarded by `rule`. */
function contractWith(rule: { id: string; pluginId: string }): AnyContractRouter {
  return {
    getThing: { "~orpc": { meta: { access: [rule] } } },
  } as unknown as AnyContractRouter;
}

function validate({
  pluginId,
  rule,
  registered,
}: {
  pluginId: string;
  rule: { id: string; pluginId: string };
  registered: string[];
}): string[] {
  const validationErrors: string[] = [];
  validateContractAccessRules({
    pluginId,
    contract: contractWith(rule),
    registeredRuleIds: new Set(registered),
    validationErrors,
  });
  return validationErrors;
}

describe("validateContractAccessRules", () => {
  it("accepts a rule registered by the contract's own plugin", () => {
    expect(
      validate({
        pluginId: "anomaly",
        rule: { id: "feed.read", pluginId: "anomaly" },
        registered: ["anomaly.feed.read"],
      }),
    ).toEqual([]);
  });

  it("accepts another plugin's registered rule, qualified by its owner", () => {
    // anomaly reads a health check configuration: the rule belongs to healthcheck.
    expect(
      validate({
        pluginId: "anomaly",
        rule: { id: "healthcheck.read", pluginId: "healthcheck" },
        registered: ["healthcheck.healthcheck.read"],
      }),
    ).toEqual([]);
  });

  it("rejects a rule nobody registered, naming the owner-qualified id", () => {
    const errors = validate({
      pluginId: "anomaly",
      rule: { id: "healthcheck.read", pluginId: "healthcheck" },
      registered: ["anomaly.feed.read"],
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("healthcheck.healthcheck.read");
  });
});
