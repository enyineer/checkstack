import { describe, expect, it, mock } from "bun:test";
import { InvalidCredentialsError, NoSuchObjectError, SizeLimitExceededError } from "ldapts";
import {
  LDAP_TEST_SIZE_LIMIT,
  ldapTestFilter,
  testLdapConfig,
  type LdapTestClient,
  type LdapTestConfig,
} from "./test-connection";

const config: LdapTestConfig = {
  url: "ldaps://ldap.example.com:636",
  bindDN: "cn=admin,dc=example,dc=com",
  bindPassword: "secret-pw",
  baseDN: "ou=users,dc=example,dc=com",
  searchFilter: "(uid={0})",
  timeout: 5000,
  tlsOptions: { rejectUnauthorized: true },
};

type SearchArgs = Parameters<LdapTestClient["search"]>;

function fakeClient(overrides: Partial<LdapTestClient> = {}) {
  const defaultSearch = async (..._args: SearchArgs) => ({
    searchEntries: [{ dn: "a" }, { dn: "b" }, { dn: "c" }] as unknown[],
  });
  return {
    bind: mock(overrides.bind ?? (async (_dn: string, _password: string) => {})),
    search: mock(overrides.search ?? defaultSearch),
    unbind: mock(overrides.unbind ?? (async () => {})),
  };
}

describe("ldapTestFilter", () => {
  it("opens every placeholder to a wildcard", () => {
    expect(ldapTestFilter({ template: "(uid={0})" })).toBe("(uid=*)");
    expect(ldapTestFilter({ template: "(|(uid={0})(mail={0}))" })).toBe("(|(uid=*)(mail=*))");
  });
});

describe("testLdapConfig", () => {
  it("binds with the service account and counts the matched entries", async () => {
    const client = fakeClient();
    const result = await testLdapConfig({ config, createClient: () => client });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("bound with the service account");
    expect(result.message).toContain("matched 3 entries");
    expect(client.bind).toHaveBeenCalledWith("cn=admin,dc=example,dc=com", "secret-pw");
    const [base, options] = client.search.mock.calls[0]!;
    expect(base).toBe("ou=users,dc=example,dc=com");
    expect(options).toMatchObject({ filter: "(uid=*)", returnAttributeValues: false, attributes: ["1.1"] });
    expect(client.unbind).toHaveBeenCalledTimes(1);
  });

  it("never puts an entry or the password in the result", async () => {
    const result = await testLdapConfig({ config, createClient: () => fakeClient() });
    expect(JSON.stringify(result)).not.toContain("secret-pw");
    expect(JSON.stringify(result)).not.toContain('"dn"');
  });

  it("searches anonymously without a service account", async () => {
    const client = fakeClient();
    const result = await testLdapConfig({
      config: { ...config, bindDN: undefined, bindPassword: undefined },
      createClient: () => client,
    });
    expect(client.bind).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.message).toContain("anonymous");
  });

  it("uses the singular for one entry", async () => {
    const result = await testLdapConfig({
      config,
      createClient: () => fakeClient({ search: async () => ({ searchEntries: [{}] }) }),
    });
    expect(result.message).toContain("matched 1 entry");
  });

  it("fails when the user search matches nothing", async () => {
    const result = await testLdapConfig({
      config,
      createClient: () => fakeClient({ search: async () => ({ searchEntries: [] }) }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("matched no entries");
    expect(result.details).toContain("(uid=*)");
  });

  it("reports a capped count as more than the limit", async () => {
    const result = await testLdapConfig({
      config,
      createClient: () =>
        fakeClient({
          search: async () => {
            throw new SizeLimitExceededError();
          },
        }),
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain(`more than ${LDAP_TEST_SIZE_LIMIT} entries`);
  });

  it("fails with a clear message when the service account is rejected", async () => {
    const client = fakeClient({
      bind: async () => {
        throw new InvalidCredentialsError();
      },
    });
    const result = await testLdapConfig({ config, createClient: () => client });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("rejected the service account");
    expect(client.search).not.toHaveBeenCalled();
    expect(client.unbind).toHaveBeenCalledTimes(1);
  });

  it("fails with the connection error when the server is unreachable", async () => {
    const result = await testLdapConfig({
      config,
      createClient: () =>
        fakeClient({
          bind: async () => {
            throw new Error("connect ECONNREFUSED 10.0.0.1:636");
          },
        }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Could not connect to ldaps://ldap.example.com:636");
    expect(result.details).toContain("ECONNREFUSED");
  });

  it("names a missing base DN", async () => {
    const result = await testLdapConfig({
      config,
      createClient: () =>
        fakeClient({
          search: async () => {
            throw new NoSuchObjectError();
          },
        }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("does not exist");
  });

  it("separates a refused search from a connection failure", async () => {
    const result = await testLdapConfig({
      config,
      createClient: () =>
        fakeClient({
          search: async () => {
            throw new Error("Insufficient access");
          },
        }),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("refused the user search");
  });
});
