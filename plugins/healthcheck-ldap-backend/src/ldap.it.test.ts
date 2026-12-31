import { expect, it } from "bun:test";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { BindCollector } from "./bind-collector";
import { SearchCollector } from "./search-collector";
import { LdapHealthCheckStrategy } from "./strategy";

const { ldap, ldapTls } = itServices;
type Client = Awaited<ReturnType<LdapHealthCheckStrategy["createClient"]>>["client"];

async function withClient<T>({
  config,
  run,
}: {
  config: Record<string, unknown>;
  run: (client: Client) => Promise<T>;
}): Promise<T> {
  const connected = await new LdapHealthCheckStrategy().createClient({ config: { timeout: 8000, ...config } });
  try {
    return await run(connected.client);
  } finally {
    await connected.close();
  }
}
const bind = ({ client }: { client: Client }) =>
  new BindCollector().execute({ config: {}, client, pluginId: "healthcheck-ldap" });
const search = ({ client, config }: { client: Client; config: Record<string, unknown> }) =>
  new SearchCollector().execute({
    config: { base: ldap.usersDn, filter: "(objectClass=*)", scope: "sub", attributes: [], sizeLimit: 100, reportEntries: 5, ...config },
    client,
    pluginId: "healthcheck-ldap",
  });

const admin = { bindDn: ldap.adminDn, bindPassword: ldap.adminPassword, allowInsecureBind: true };
const plain = { host: ldap.host, port: ldap.port, security: "none", ...admin };

describeItService("ldap", "ldap: plain (OpenLDAP)", () => {
  it("binds with the admin DN and reports bind time", async () => {
    const out = await withClient({ config: plain, run: (client) => bind({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.bound).toBe(true);
    expect(out.result.resultCode).toBe(0);
    expect(out.result.bindTimeMs).toBeGreaterThanOrEqual(0);
    expect(out.result.tlsEstablished).toBe(false);
  });

  it("a rejected bind (49) is a metric, not an error", async () => {
    const out = await withClient({ config: { ...plain, bindPassword: "wrong" }, run: (client) => bind({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.attempted).toBe(true);
    expect(out.result.bound).toBe(false);
    expect(out.result.resultCode).toBe(49);
  });

  it("withholds the credentials on an unencrypted connection unless allowed", async () => {
    const out = await withClient({ config: { ...plain, allowInsecureBind: false }, run: (client) => bind({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.attempted).toBe(false);
    expect(out.result.skippedReason).toContain("not encrypted");
  });

  it("search returns the count and the selected attributes", async () => {
    const out = await withClient({
      config: plain,
      run: (client) => search({ client, config: { filter: "(uid=alice)", attributes: ["mail", "cn"] } }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.searchOk).toBe(true);
    expect(out.result.resultCount).toBe(1);
    expect(out.result.values).toContain("alice@checkstack.test");
    expect(JSON.parse(out.result.entries ?? "[]")[0].cn).toBe("Alice Admin");
  });

  it("a search with ZERO results is a success (count 0), not an error", async () => {
    const out = await withClient({
      config: plain,
      run: (client) => search({ client, config: { filter: "(uid=nobody-here)" } }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.searchOk).toBe(true);
    expect(out.result.resultCode).toBe(0);
    expect(out.result.resultCount).toBe(0);
  });

  it("a missing base DN (32) is the server's answer: a metric, not an error", async () => {
    const out = await withClient({
      config: plain,
      run: (client) => search({ client, config: { base: "ou=missing,dc=checkstack,dc=test" } }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.searchOk).toBe(false);
    expect(out.result.resultCode).toBe(32);
    expect(out.result.resultCount).toBe(0);
  });

  it("reaching the size limit is reported as a metric, not thrown", async () => {
    const out = await withClient({
      config: plain,
      run: (client) => search({ client, config: { sizeLimit: 1 } }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.sizeLimitExceeded).toBe(true);
    expect(out.result.resultCount).toBe(1);
    expect(out.result.searchOk).toBe(true);
  });

  it("a closed port rejects createClient quickly", async () => {
    const port = await freePort();
    await expect(
      new LdapHealthCheckStrategy().createClient({ config: { host: "127.0.0.1", port, security: "none", timeout: 2000 } }),
    ).rejects.toThrow();
  });
});

describeItService("ldapTls", "ldap: StartTLS and LDAPS (OpenLDAP)", () => {
  const starttls = { host: ldapTls.host, port: ldapTls.port, security: "starttls", verifyCertificate: false, bindDn: ldapTls.adminDn, bindPassword: ldapTls.adminPassword };
  const ldaps = { host: ldapTls.host, port: ldapTls.ldapsPort, security: "ldaps", verifyCertificate: false, bindDn: ldapTls.adminDn, bindPassword: ldapTls.adminPassword };

  it("StartTLS upgrades, reports the (self-signed) certificate and binds without allowInsecureBind", async () => {
    const out = await withClient({ config: starttls, run: (client) => bind({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(false);
    expect(out.result.bound).toBe(true);
    expect(out.result.tlsProtocol).toMatch(/TLS/);
  });

  it("LDAPS connects, binds and searches", async () => {
    const out = await withClient({
      config: ldaps,
      run: async (client) => ({ bind: await bind({ client }), search: await search({ client, config: { base: ldapTls.usersDn, filter: "(uid=bob)" } }) }),
    });
    expect(out.bind.result.tlsEstablished).toBe(true);
    expect(out.bind.result.bound).toBe(true);
    expect(out.search.result.resultCount).toBe(1);
  });

  it("an untrusted certificate with verification on is a transport failure (StartTLS and LDAPS)", async () => {
    await expect(
      new LdapHealthCheckStrategy().createClient({ config: { ...starttls, verifyCertificate: true, timeout: 5000 } }),
    ).rejects.toThrow();
    await expect(
      new LdapHealthCheckStrategy().createClient({ config: { ...ldaps, verifyCertificate: true, timeout: 5000 } }),
    ).rejects.toThrow();
  });
});
