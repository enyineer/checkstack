import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import { shouldRelayToAnonymous } from "./anonymous-relay";

const statusRule = defineAccessRule({ plugin: { pluginId: "healthcheck" }, label: "Healthcheck status", labelPlural: "Healthcheck statuses", resource: "healthcheck.status", level: "read", description: "View health check status" });

describe("shouldRelayToAnonymous", () => {
  it("never relays a signal that declares no rule", () => {
    expect(shouldRelayToAnonymous({ accessRule: undefined, anonymousRules: ["*"] })).toBe(false);
  });

  it("does not relay when the Anonymous role lacks the rule (the 1.0 default)", () => {
    expect(shouldRelayToAnonymous({ accessRule: statusRule, anonymousRules: [] })).toBe(false);
    expect(
      shouldRelayToAnonymous({
        accessRule: statusRule,
        anonymousRules: ["statuspage.published.read", "triage.wall.read"],
      }),
    ).toBe(false);
  });

  it("relays once an admin grants the rule to the Anonymous role", () => {
    expect(
      shouldRelayToAnonymous({
        accessRule: statusRule,
        anonymousRules: ["healthcheck.healthcheck.status.read"],
      }),
    ).toBe(true);
  });

  it("does not accept another plugin's identically named rule", () => {
    expect(
      shouldRelayToAnonymous({
        accessRule: statusRule,
        anonymousRules: ["other.healthcheck.status.read"],
      }),
    ).toBe(false);
  });
});
