import { describe, expect, it } from "bun:test";
import { ldapConfigV6, ldapStrategy } from "./index";

describe("whether LDAP is set up", () => {
  it("is not set up while it names the example server the form starts from", () => {
    expect(ldapStrategy.isConfigured?.({ config: ldapConfigV6.parse({}) })).toBe(false);
  });

  it("is set up with a server of their own", () => {
    const config = ldapConfigV6.parse({ url: "ldaps://directory.acme.dev:636" });
    expect(ldapStrategy.isConfigured?.({ config })).toBe(true);
  });
});
