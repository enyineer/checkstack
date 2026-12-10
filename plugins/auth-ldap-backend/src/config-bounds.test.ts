import { describe, it, expect } from "bun:test";
import { enforceConfigBounds, isSecretSchema } from "@checkstack/backend-api";
import { ldapConfigV4 } from "./index";

describe("ldap config bounds", () => {
  it("accepts the defaults", () => {
    expect(ldapConfigV4.safeParse({}).success).toBe(true);
  });
  it("rejects an oversized url", () => {
    expect(
      ldapConfigV4.safeParse({ url: `ldaps://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
  });
  it("rejects a timeout of zero or above 120 seconds", () => {
    expect(ldapConfigV4.safeParse({ timeout: 0 }).success).toBe(false);
    expect(ldapConfigV4.safeParse({ timeout: 120_001 }).success).toBe(false);
    expect(ldapConfigV4.safeParse({ timeout: 1.5 }).success).toBe(false);
  });
  it("rejects too many group mappings and empty group names", () => {
    const mapping = { directoryGroup: "g", checkstackRole: "r" };
    const base = { groupMapping: { enabled: true, memberOfAttribute: "memberOf" } };
    expect(
      ldapConfigV4.safeParse({
        groupMapping: { ...base.groupMapping, mappings: Array.from({ length: 501 }, () => mapping) },
      }).success,
    ).toBe(false);
    expect(
      ldapConfigV4.safeParse({
        groupMapping: { ...base.groupMapping, mappings: [{ ...mapping, directoryGroup: "" }] },
      }).success,
    ).toBe(false);
  });
  it("keeps the bind password a secret field after bounding", () => {
    expect(isSecretSchema(ldapConfigV4.shape.bindPassword)).toBe(true);
    expect(
      ldapConfigV4.safeParse({ bindPassword: "x".repeat(4097) }).success,
    ).toBe(false);
  });

  it("passes the registration-time bounds audit", () => {
    expect(() =>
      enforceConfigBounds({ label: "auth strategy ldap", schema: ldapConfigV4 }),
    ).not.toThrow();
  });
});
