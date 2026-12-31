import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { BindCollector } from "./bind-collector";
import { SearchCollector } from "./search-collector";
import { LdapHealthCheckStrategy } from "./strategy";

describe("LDAP strategy guards", () => {
  it("refuses a cloud-metadata address before connecting", async () => {
    await expect(
      new LdapHealthCheckStrategy().createClient({ config: { host: "169.254.169.254", security: "none" } }),
    ).rejects.toThrow(/denied egress range/);
  });
  it("rejects an empty rendered host and an unknown security mode", async () => {
    await expect(new LdapHealthCheckStrategy().createClient({ config: { host: " " } })).rejects.toThrow(/Rendered host is empty/);
    expect(new LdapHealthCheckStrategy().config.schema.safeParse({ host: "h", security: "tls" }).success).toBe(false);
  });
});

describe("LDAP collectors", () => {
  it("a search whose connection drops is a collector error (transport failure)", async () => {
    const out = await new SearchCollector().execute({
      config: { base: "dc=x", filter: "(a=b)", scope: "sub", attributes: [], sizeLimit: 10, reportEntries: 1 },
      client: { exec: async () => { throw new Error("socket hang up"); } },
      pluginId: "x",
    });
    expect(out.error).toContain("socket hang up");
  });

  it("aggregates search results", () => {
    const collector = new SearchCollector();
    const first = collector.mergeResult({
      existing: undefined,
      run: { status: "healthy", metadata: { searchOk: true, resultCode: 0, resultCount: 2, sizeLimitExceeded: false, searchTimeMs: 10 } },
    });
    const second = collector.mergeResult({
      existing: first,
      run: { status: "unhealthy", metadata: { searchOk: false, resultCode: 32, resultCount: 0, sizeLimitExceeded: false, searchTimeMs: 30 } },
    });
    expect(second.okRate.rate).toBe(50);
    expect(second.avgResultCount.avg).toBe(1);
  });
});

describe("LDAP config bounds", () => {
  for (const [role, schema] of Object.entries({
    strategy: new LdapHealthCheckStrategy().config.schema,
    bind: new BindCollector().config.schema,
    search: new SearchCollector().config.schema,
  })) {
    it(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }
});
