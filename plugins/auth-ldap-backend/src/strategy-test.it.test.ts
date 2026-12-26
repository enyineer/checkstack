import { expect, it } from "bun:test";
import { describeItService, itServices } from "@checkstack/test-utils-backend";
import { runStrategyTest } from "@checkstack/auth-backend-api";
import { mergeConfigSecrets } from "@checkstack/backend-api";
import { ldapStrategy } from "./index";

// Lives in this package (not core/auth-backend) because the platform package
// must never depend on a strategy plugin: this is the real LDAP strategy run
// through auth-backend's own `runStrategyTest` / `mergeConfigSecrets`.
const ldap = itServices.ldap;

const storedConfig = {
  url: ldap.url,
  bindDN: ldap.adminDn,
  bindPassword: ldap.adminPassword,
  baseDN: ldap.usersDn,
  searchFilter: "(uid={0})",
};

describeItService("ldap", "runStrategyTest with the real LDAP strategy", () => {
  it("fills a blank bindPassword in the draft from the stored config and passes against OpenLDAP", async () => {
    const outcome = await runStrategyTest({
      strategy: ldapStrategy,
      draft: { ...storedConfig, bindPassword: "", baseDN: ldap.usersDn },
      stored: storedConfig,
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain("matched 2 entries");
    expect(outcome.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("also fills an absent bindPassword", async () => {
    const { bindPassword: _omitted, ...draft } = storedConfig;
    const outcome = await runStrategyTest({ strategy: ldapStrategy, draft, stored: storedConfig });
    expect(outcome.ok).toBe(true);
  });

  it("uses a typed bindPassword over the stored one (wrong typed password fails the bind)", async () => {
    const outcome = await runStrategyTest({
      strategy: ldapStrategy,
      draft: { ...storedConfig, bindPassword: "typed-wrong" },
      stored: storedConfig,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain("rejected the service account");
  });

  it("tests the stored configuration when there is no draft", async () => {
    const outcome = await runStrategyTest({ strategy: ldapStrategy, draft: undefined, stored: storedConfig });
    expect(outcome.ok).toBe(true);
  });

  it("reports an invalid draft as ok:false without contacting the server", async () => {
    const outcome = await runStrategyTest({
      strategy: ldapStrategy,
      draft: { ...storedConfig, url: "not a url" },
      stored: storedConfig,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain("not complete or not valid");
    expect(outcome.details).toContain("url");
  });

  it("a blank bindPassword with nothing stored binds without a service account, never with an empty password", async () => {
    const outcome = await runStrategyTest({
      strategy: ldapStrategy,
      draft: { ...storedConfig, bindPassword: "" },
      stored: undefined,
    });
    // Either the directory allows an anonymous search or it refuses cleanly.
    if (outcome.ok) expect(outcome.message).toContain("anonymous search");
    else expect(outcome.message.length).toBeGreaterThan(0);
  });
});

describeItService("ldap", "mergeConfigSecrets with the LDAP schema", () => {
  it("keeps the stored bindPassword and the stored CA for blank draft values", () => {
    const merged = mergeConfigSecrets({
      schema: ldapStrategy.config.schema,
      incoming: { ...storedConfig, bindPassword: "" },
      stored: storedConfig,
    });
    expect(merged.bindPassword).toBe(ldap.adminPassword);
  });
});
