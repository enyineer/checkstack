import { expect, it } from "bun:test";
import { resolveText } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { ldapConfigV6, ldapStrategy } from "./index";
import { testLdapConfig, type LdapTestConfig } from "./test-connection";

const ldap = itServices.ldap;

function config(overrides: Partial<LdapTestConfig> = {}): LdapTestConfig {
  return {
    url: ldap.url,
    bindDN: ldap.adminDn,
    bindPassword: ldap.adminPassword,
    baseDN: ldap.usersDn,
    searchFilter: "(uid={0})",
    timeout: 5000,
    tlsOptions: { rejectUnauthorized: true },
    ...overrides,
  };
}

describeItService("ldap", "testLdapConfig against OpenLDAP", () => {
  it("binds with the service account and the user search matches both fixture users", async () => {
    const result = await testLdapConfig({ config: config() });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("bound with the service account");
    expect(result.message).toContain("matched 2 entries");
    expect(result.details).toContain(`Base DN: ${ldap.usersDn}`);
    expect(result.details).toContain("Filter tried: (uid=*)");
  });

  it("counts a narrowed filter (only objects matching the template)", async () => {
    const result = await testLdapConfig({
      config: config({ searchFilter: "(&(objectClass=inetOrgPerson)(uid={0}))" }),
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("matched 2 entries");
  });

  it("fails with the bind message when the service account password is wrong", async () => {
    const result = await testLdapConfig({ config: config({ bindPassword: "definitely-wrong" }) });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("rejected the service account");
    expect(result.details).toBeTruthy();
  });

  it("fails with the bind message when the service account DN does not exist", async () => {
    const result = await testLdapConfig({
      config: config({ bindDN: `cn=nobody,${ldap.baseDn}` }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("rejected the service account");
  });

  it("fails with the base DN hint when the base DN does not exist", async () => {
    const result = await testLdapConfig({
      config: config({ baseDN: `ou=missing,${ldap.baseDn}` }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("user base DN does not exist");
    expect(result.message).toContain(`ou=missing,${ldap.baseDn}`);
  });

  it("fails with the filter hint when the filter matches no entries", async () => {
    const result = await testLdapConfig({
      config: config({ searchFilter: "(&(uid={0})(objectClass=device))" }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("matched no entries");
    expect(result.message).toContain("user base DN and the search filter");
    expect(result.details).toContain("Filter tried: (&(uid=*)(objectClass=device))");
  });

  it("fails as a connect failure when nothing listens on the port", async () => {
    const port = await freePort();
    const result = await testLdapConfig({
      config: config({ url: `ldap://127.0.0.1:${port}`, timeout: 2000 }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain(`Could not connect to ldap://127.0.0.1:${port}`);
  });

  it("searches anonymously without a service account when the directory allows it", async () => {
    const result = await testLdapConfig({
      config: config({ bindDN: undefined, bindPassword: undefined }),
    });
    // OpenLDAP (osixia default ACLs) either allows anonymous reads or refuses; both
    // must be reported cleanly, never thrown.
    if (result.ok) {
      expect(result.message).toContain("anonymous search");
    } else {
      expect(resolveText(result.message).length).toBeGreaterThan(0);
    }
  });
});

describeItService("ldap", "ldapStrategy.test hook", () => {
  it("runs the real test through the strategy hook with a parsed config", async () => {
    const parsed = ldapConfigV6.parse({
      url: ldap.url,
      bindDN: ldap.adminDn,
      bindPassword: ldap.adminPassword,
      baseDN: ldap.usersDn,
    });
    const result = await ldapStrategy.testConnection?.({ config: parsed });
    expect(result?.ok).toBe(true);
    expect(result?.message).toContain("matched 2 entries");
  });
});
