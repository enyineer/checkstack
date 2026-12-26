import { describe, it, expect } from "bun:test";
import { enforceConfigBounds } from "@checkstack/backend-api";
import { isSecretSchema } from "@checkstack/common";
import { z } from "zod";
import { ldapConfigV6, ldapStrategy } from "./index";

describe("ldap config bounds", () => {
  it("accepts the defaults", () => {
    expect(ldapConfigV6.safeParse({}).success).toBe(true);
  });
  it("rejects an oversized url", () => {
    expect(
      ldapConfigV6.safeParse({ url: `ldaps://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
  });
  it("rejects a timeout of zero or above 120 seconds", () => {
    expect(ldapConfigV6.safeParse({ timeout: 0 }).success).toBe(false);
    expect(ldapConfigV6.safeParse({ timeout: 120_001 }).success).toBe(false);
    expect(ldapConfigV6.safeParse({ timeout: 1.5 }).success).toBe(false);
  });
  it("rejects too many group mappings and empty group names", () => {
    const mapping = { directoryGroup: "g", checkstackRole: "r" };
    const base = { groupMapping: { enabled: true, memberOfAttribute: "memberOf" } };
    expect(
      ldapConfigV6.safeParse({
        groupMapping: { ...base.groupMapping, mappings: Array.from({ length: 501 }, () => mapping) },
      }).success,
    ).toBe(false);
    expect(
      ldapConfigV6.safeParse({
        groupMapping: { ...base.groupMapping, mappings: [{ ...mapping, directoryGroup: "" }] },
      }).success,
    ).toBe(false);
  });
  it("keeps the bind password a secret field after bounding", () => {
    expect(isSecretSchema(ldapConfigV6.shape.bindPassword)).toBe(true);
    expect(
      ldapConfigV6.safeParse({ bindPassword: "x".repeat(4097) }).success,
    ).toBe(false);
  });

  it("passes the registration-time bounds audit", () => {
    expect(() =>
      enforceConfigBounds({ label: "auth strategy ldap", schema: ldapConfigV6 }),
    ).not.toThrow();
  });
});

describe("ldap config migration to v5", () => {
  it("drops linkExistingAccountsByEmail from stored v4 configs (no email linking)", () => {
    const steps = ldapStrategy.config.migrations ?? [];
    const v4ToV5 = steps.find((s) => s.fromVersion === 4 && s.toVersion === 5);
    expect(v4ToV5).toBeDefined();
    const migrated = z
      .record(z.string(), z.unknown())
      .parse(
        v4ToV5?.migrate({
          ...ldapConfigV6.parse({}),
          linkExistingAccountsByEmail: true,
        }),
      );
    expect("linkExistingAccountsByEmail" in migrated).toBe(false);
    expect(ldapConfigV6.safeParse(migrated).success).toBe(true);
    expect(ldapStrategy.config.version).toBe(6);
    expect(ldapStrategy.supportsLinkIntent).toBe(true);
  });
});
