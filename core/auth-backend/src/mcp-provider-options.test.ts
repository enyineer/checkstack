import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMcpProviderOptions } from "./mcp-provider-options";

const build = (allowDcr: boolean) =>
  buildMcpProviderOptions({
    baseUrl: "https://cs.example.com",
    allowDynamicClientRegistration: allowDcr,
    accessRuleIds: ["incident.incident.read"],
    hashToken: (t) => `h:${t}`,
  });

describe("buildMcpProviderOptions", () => {
  test("binds tokens to the MCP endpoint resource", () => {
    expect(build(true).resource).toBe("https://cs.example.com/api/ai/mcp");
  });

  // MCP CLI clients (Claude Code, Cursor, the MCP SDK) register an RFC 8252
  // loopback redirect (`http://127.0.0.1:<port>/callback`) WITHOUT sending
  // `application_type`. Better Auth's default ("web") rejects every loopback
  // redirect, so DCR would fail for exactly the clients MCP exists for.
  test("infers native application_type for loopback-redirect DCR clients", () => {
    expect(build(true).clientRegistrationDefaultApplicationType).toBe("infer");
  });

  test("DCR follows the admin toggle", () => {
    expect(build(true).allowDynamicClientRegistration).toBe(true);
    expect(build(true).allowUnauthenticatedClientRegistration).toBe(true);
    expect(build(false).allowDynamicClientRegistration).toBe(false);
    expect(build(false).allowUnauthenticatedClientRegistration).toBe(false);
  });

  test("offers the bundles, the write-level markers and every access rule as scopes", () => {
    expect(build(true).scopes).toEqual([
      "openid",
      "profile",
      "email",
      "offline_access",
      "checkstack:read",
      "checkstack:write:none",
      "checkstack:write:safe",
      "checkstack:write",
      "checkstack:level:safe",
      "checkstack:level:all",
      "incident.incident.read",
    ]);
  });

  test("discovery advertises identity scopes, the read bundle and the write-level markers", () => {
    expect(build(true).advertisedMetadata?.scopes_supported).toEqual([
      "openid",
      "profile",
      "email",
      "offline_access",
      "checkstack:read",
      "checkstack:write:none",
      "checkstack:write:safe",
      "checkstack:write",
    ]);
  });

  // Better Auth only lets a client request scopes from its OWN stored list, and
  // MCP clients request every advertised scope. A scope added to discovery
  // after a client registered makes that client's every sign-in fail with
  // `invalid_scope` (the write-level markers did exactly this). So every
  // advertised scope beyond the ones clients registered with from the start
  // must be granted to existing clients by a migration.
  test("every advertised scope added later is backfilled to existing clients by a migration", () => {
    const registeredFromTheStart = new Set([
      "openid",
      "profile",
      "email",
      "offline_access",
      "checkstack:read",
      "checkstack:write",
    ]);
    const drizzleDir = join(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
    const migrationSql = readdirSync(drizzleDir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(join(drizzleDir, f), "utf8"))
      .join("\n");
    const advertised = build(true).advertisedMetadata?.scopes_supported ?? [];
    const notBackfilled = advertised.filter(
      (scope) =>
        !registeredFromTheStart.has(scope) &&
        !migrationSql.includes(`'${scope}'`),
    );
    expect(notBackfilled).toEqual([]);
  });

  test("tokens are stored with the given hash", () => {
    expect(build(true).storeTokens).toEqual({ hash: expect.any(Function) });
  });
});

describe("buildMcpProviderOptions token lifetimes", () => {
  test("defaults to a 1h access token and a 30 day sliding refresh token", () => {
    const opts = build(true);
    expect(opts.accessTokenExpiresIn).toBe(3600);
    expect(opts.refreshTokenExpiresIn).toBe(30 * 24 * 60 * 60);
  });

  test("applies the configured lifetimes", () => {
    const opts = buildMcpProviderOptions({
      baseUrl: "https://cs.example.com",
      allowDynamicClientRegistration: false,
      accessRuleIds: [],
      hashToken: (t) => t,
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 7 * 24 * 60 * 60,
    });
    expect(opts.accessTokenExpiresIn).toBe(900);
    expect(opts.refreshTokenExpiresIn).toBe(7 * 24 * 60 * 60);
  });
});
