import { describe, expect, it } from "bun:test";
import { changedAuthSettingKeys } from "./auth-settings-diff";

describe("changedAuthSettingKeys", () => {
  it("names the changed settings and strategies, never values", () => {
    const before = {
      credentialEnabled: true,
      registrationAllowed: true,
      strategySettings: [
        { id: "github", enabled: false, config: { clientSecret: "x" } },
        { id: "oidc", enabled: true, config: {} },
      ],
    };
    const after = {
      credentialEnabled: true,
      registrationAllowed: false,
      strategySettings: [
        { id: "github", enabled: true, config: { clientSecret: "s3cr3t" } },
        { id: "oidc", enabled: true, config: {} },
      ],
    };
    const keys = changedAuthSettingKeys({ before, after });
    expect(keys).toEqual(["registrationAllowed", "strategy github"]);
    expect(keys.join(" ")).not.toContain("s3cr3t");
  });

  it("tells a late-registered strategy from an edited one", () => {
    // Regression (UX critic L14): the boot-time reload of strategies that
    // registered after the first build read as a database change.
    const keys = changedAuthSettingKeys({
      before: { strategySettings: [{ id: "oidc", enabled: true }] },
      after: {
        strategySettings: [
          { id: "oidc", enabled: true },
          { id: "ldap", enabled: false },
        ],
      },
    });
    expect(keys).toEqual(["strategy ldap (newly registered)"]);
  });

  it("reports nothing for the first build", () => {
    expect(changedAuthSettingKeys({ before: undefined, after: { a: 1 } })).toEqual([]);
  });
});
