import { describe, expect, test } from "bun:test";

import { mcpOAuthSettings, registrationSettings } from "@checkstack/auth-common";

// These platform meta-config schemas encode security-relevant fail-safe
// defaults (the OAuth Authorization Server and Dynamic Client Registration are
// OFF until an operator opts in; the DCR rate-limit must stay a positive
// integer). A regression that flips a default or drops a constraint has
// user-visible / security blast radius, so guard the defaults explicitly.

describe("mcpOAuthSettings", () => {
  test("an empty config resolves to the fail-safe defaults", () => {
    expect(mcpOAuthSettings.schema.parse({})).toEqual({
      enabled: false,
      allowDynamicClientRegistration: false,
      dcrRateLimitMax: 5,
      dcrRateLimitWindowSeconds: 3600,
      writeTools: "all",
      accessTokenTtlSeconds: 3600,
      refreshTokenTtlSeconds: 30 * 24 * 60 * 60,
    });
  });

  test("explicit values override the defaults", () => {
    expect(
      mcpOAuthSettings.schema.parse({
        enabled: true,
        allowDynamicClientRegistration: true,
        dcrRateLimitMax: 10,
        dcrRateLimitWindowSeconds: 60,
        writeTools: "none",
        accessTokenTtlSeconds: 900,
        refreshTokenTtlSeconds: 86_400,
      }),
    ).toEqual({
      enabled: true,
      allowDynamicClientRegistration: true,
      dcrRateLimitMax: 10,
      dcrRateLimitWindowSeconds: 60,
      writeTools: "none",
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 86_400,
    });
  });

  test.each([
    ["zero max", { dcrRateLimitMax: 0 }],
    ["negative max", { dcrRateLimitMax: -1 }],
    ["non-integer max", { dcrRateLimitMax: 1.5 }],
    ["zero window", { dcrRateLimitWindowSeconds: 0 }],
    ["negative window", { dcrRateLimitWindowSeconds: -1 }],
    ["non-integer window", { dcrRateLimitWindowSeconds: 60.5 }],
    ["unknown write policy", { writeTools: "everything" }],
    ["access token under 5 minutes", { accessTokenTtlSeconds: 299 }],
    ["access token over 24 hours", { accessTokenTtlSeconds: 86_401 }],
    ["refresh token under 1 hour", { refreshTokenTtlSeconds: 3599 }],
    ["refresh token over 365 days", { refreshTokenTtlSeconds: 365 * 86_400 + 1 }],
    ["non-integer access token", { accessTokenTtlSeconds: 600.5 }],
  ])("rejects %s", (_label, patch) => {
    expect(() => mcpOAuthSettings.schema.parse(patch)).toThrow();
  });

  test("has a stable version and config id", () => {
    expect(mcpOAuthSettings.version).toBe(1);
    expect(mcpOAuthSettings.id).toBe("ai.mcp-oauth");
  });
});

describe("registrationSettings", () => {
  test("registration is off by default", () => {
    expect(registrationSettings.schema.parse({})).toEqual({
      allowRegistration: false,
      allowPasswordForProviderUsers: false,
    });
  });

  test("registration can be turned on", () => {
    expect(
      registrationSettings.schema.parse({ allowRegistration: true }),
    ).toEqual({ allowRegistration: true, allowPasswordForProviderUsers: false });
  });

  test("rejects a non-boolean allowRegistration", () => {
    expect(() =>
      registrationSettings.schema.parse({ allowRegistration: "yes" }),
    ).toThrow();
  });

  test("has a stable version and config id", () => {
    expect(registrationSettings.version).toBe(1);
    expect(registrationSettings.id).toBe("platform.registration");
  });
});
