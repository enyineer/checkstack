import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import {
  assertConfigSecretReferencesAllowed,
  hasGlobalConfigurationManage,
  resolveConfigSecretReferenceAccess,
} from "./secret-reference-access";

/**
 * Behavioral drift guard for the handler-enforced secret-reference rule on
 * createConfiguration / updateConfiguration / createAndAssign: a NEWLY added
 * `${{ secrets.* }}` reference needs global configuration manage or
 * `secrets.secret-reference.operate`; unchanged references always pass.
 */

const GLOBAL_MANAGE = "healthcheck.healthcheck.manage";
const SECRET_USE = "secrets.secret-reference.operate";

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});
const teamOnly = user(["healthcheck.healthcheck.read"]);

const withRef = (name: string) => ({
  config: { url: "https://example.test" },
  collectors: [
    {
      id: "c1",
      collectorId: "script",
      config: { secretEnv: { TOKEN: `\${{ secrets.${name} }}` } },
    },
  ],
});

describe("hasGlobalConfigurationManage", () => {
  test("global manage, wildcard and services; not team-only or read", () => {
    expect(hasGlobalConfigurationManage(user([GLOBAL_MANAGE]))).toBe(true);
    expect(hasGlobalConfigurationManage(user(["*"]))).toBe(true);
    expect(
      hasGlobalConfigurationManage({ type: "service", pluginId: "gitops" }),
    ).toBe(true);
    expect(hasGlobalConfigurationManage(teamOnly)).toBe(false);
    expect(hasGlobalConfigurationManage(undefined)).toBe(false);
  });
});

describe("resolveConfigSecretReferenceAccess", () => {
  test("global manage holder may add a reference", () => {
    expect(
      resolveConfigSecretReferenceAccess({
        user: user([GLOBAL_MANAGE]),
        previous: undefined,
        next: withRef("PROD_DB"),
      }).allowed,
    ).toBe(true);
  });

  test("team-only manager without the use rule is rejected for a new reference", () => {
    const verdict = resolveConfigSecretReferenceAccess({
      user: teamOnly,
      previous: withRef("OLD"),
      next: withRef("PROD_DB"),
    });
    expect(verdict.allowed).toBe(false);
    if (!verdict.allowed) expect(verdict.secretNames).toEqual(["PROD_DB"]);
  });

  test("team-only manager holding secrets.secret-reference.operate may add it", () => {
    expect(
      resolveConfigSecretReferenceAccess({
        user: user([SECRET_USE]),
        previous: undefined,
        next: withRef("PROD_DB"),
      }).allowed,
    ).toBe(true);
  });

  test("unchanged references keep saving for a team-only manager", () => {
    expect(
      resolveConfigSecretReferenceAccess({
        user: teamOnly,
        previous: withRef("PROD_DB"),
        next: { ...withRef("PROD_DB"), config: { url: "https://other.test" } },
      }).allowed,
    ).toBe(true);
  });

  test("a reference in a strategy x-secret field counts too", () => {
    expect(
      resolveConfigSecretReferenceAccess({
        user: teamOnly,
        previous: undefined,
        next: { config: { authToken: "${{ secrets.ADMIN_TOKEN }}" } },
      }).allowed,
    ).toBe(false);
  });
});

describe("assertConfigSecretReferencesAllowed", () => {
  test("throws FORBIDDEN naming the secret", () => {
    try {
      assertConfigSecretReferencesAllowed({
        user: teamOnly,
        previous: undefined,
        next: withRef("PROD_DB"),
      });
      throw new Error("expected FORBIDDEN");
    } catch (error) {
      expect(error).toBeInstanceOf(ORPCError);
      const orpcError = error as ORPCError<string, unknown>;
      expect(orpcError.code).toBe("FORBIDDEN");
      expect(orpcError.message).toContain('"PROD_DB"');
    }
  });

  test("does not throw for an allowed write", () => {
    expect(() =>
      assertConfigSecretReferencesAllowed({
        user: user([GLOBAL_MANAGE]),
        previous: undefined,
        next: withRef("PROD_DB"),
      }),
    ).not.toThrow();
  });
});
