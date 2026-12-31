import { describe, expect, it, test } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import {
  DEFAULT_MCP_OAUTH_SETTINGS,
  MCP_WRITE_LEVEL_ONLY_SCOPES,
  MCP_WRITE_TOOLS_LEVEL_SCOPES,
  MCP_WRITE_TOOLS_POLICIES,
  MCP_WRITE_TOOLS_SCOPES,
  OAUTH_TOKEN_TTL_BOUNDS,
  mcpOAuthSettings,
  mcpOAuthSettingsSchema,
  resolveEffectiveWriteTools,
  writeToolsLevelFromScopes,
  writeToolsLevelScope,
  writeToolsLevelsUpTo,
} from "./mcp-oauth-settings";

type JsonProps = Record<string, Record<string, unknown>>;
const props = (toJsonSchema(mcpOAuthSettingsSchema) as { properties: JsonProps }).properties;

describe("mcpOAuthSettingsSchema", () => {
  it("keeps the stored shape: the defaults parse unchanged", () => {
    expect(mcpOAuthSettingsSchema.parse({})).toEqual(DEFAULT_MCP_OAUTH_SETTINGS);
  });

  it("enforces the token lifetime bounds of OAUTH_TOKEN_TTL_BOUNDS, in whole seconds", () => {
    for (const [key, bounds] of [
      ["accessTokenTtlSeconds", OAUTH_TOKEN_TTL_BOUNDS.accessToken],
      ["refreshTokenTtlSeconds", OAUTH_TOKEN_TTL_BOUNDS.refreshToken],
    ] as const) {
      const at = (value: number) =>
        mcpOAuthSettingsSchema.safeParse({ [key]: value }).success;
      expect(at(bounds.min)).toBe(true);
      expect(at(bounds.max)).toBe(true);
      expect(at(bounds.min - 1)).toBe(false);
      expect(at(bounds.max + 1)).toBe(false);
      expect(at(bounds.min + 0.5)).toBe(false);
      expect(props[key]).toMatchObject({
        minimum: bounds.min,
        maximum: bounds.max,
        "x-duration": { storedAs: "s" },
      });
    }
  });

  it("serves the form hints: durations and labeled enum, under the heading of its card", () => {
    expect(props.dcrRateLimitWindowSeconds["x-duration"]).toMatchObject({ storedAs: "s" });
    expect(Object.keys(props.writeTools["x-enum-labels"] as object)).toEqual([
      ...MCP_WRITE_TOOLS_POLICIES,
    ]);
    const root = toJsonSchema(mcpOAuthSettingsSchema) as { "x-sections"?: Array<{ id: string }> };
    expect(root["x-sections"]).toBeUndefined();
  });

  it("rejects an unknown write-tools policy in the update procedure", () => {
    const input = mcpOAuthSettings.procedures.setMcpOAuthSettings["~orpc"].inputSchema;
    expect(input?.["~standard"].validate({ writeTools: "everything" })).toMatchObject({
      issues: expect.any(Array),
    });
    expect(input?.["~standard"].validate({ writeTools: "none" })).not.toHaveProperty("issues");
  });
});

describe("write-tools level scopes", () => {
  test("every level has a distinct marker scope", () => {
    const scopes = MCP_WRITE_TOOLS_POLICIES.map(writeToolsLevelScope);
    expect(new Set(scopes).size).toBe(MCP_WRITE_TOOLS_POLICIES.length);
    expect(MCP_WRITE_TOOLS_LEVEL_SCOPES).toEqual(
      MCP_WRITE_TOOLS_POLICIES.map((level) => MCP_WRITE_TOOLS_SCOPES[level]),
    );
  });

  test.each([
    ["none", [MCP_WRITE_TOOLS_SCOPES.none, "checkstack:read"]],
    ["non-destructive", [MCP_WRITE_TOOLS_SCOPES["non-destructive"]]],
    ["all", [MCP_WRITE_TOOLS_SCOPES.all]],
    ["non-destructive", [MCP_WRITE_LEVEL_ONLY_SCOPES["non-destructive"], "catalog.system.manage"]],
    ["all", [MCP_WRITE_LEVEL_ONLY_SCOPES.all, "catalog.system.manage"]],
    // The weakest level that is named counts.
    ["none", [MCP_WRITE_TOOLS_SCOPES.none, MCP_WRITE_LEVEL_ONLY_SCOPES.all]],
    ["non-destructive", [MCP_WRITE_LEVEL_ONLY_SCOPES["non-destructive"], MCP_WRITE_TOOLS_SCOPES.all]],
  ] as const)("reads %s back from its granted scopes", (level, scopes) => {
    expect(writeToolsLevelFromScopes(scopes)).toBe(level);
  });

  test("a token with no level scope is read-only, whatever rules it names", () => {
    expect(writeToolsLevelFromScopes(["checkstack:read", "checkstack:write"])).toBe("all");
    expect(writeToolsLevelFromScopes(["incident.incident.operate"])).toBe("none");
    expect(writeToolsLevelFromScopes(["catalog.system.manage"])).toBe("none");
    expect(writeToolsLevelFromScopes(["checkstack:read"])).toBe("none");
    expect(writeToolsLevelFromScopes(["openid", "catalog.system.read"])).toBe("none");
    expect(writeToolsLevelFromScopes([])).toBe("none");
  });
});

describe("resolveEffectiveWriteTools", () => {
  test("takes the lower of the choice and the ceiling", () => {
    expect(
      resolveEffectiveWriteTools({ choice: "all", ceiling: "none" }),
    ).toBe("none");
    expect(
      resolveEffectiveWriteTools({ choice: "none", ceiling: "all" }),
    ).toBe("none");
    expect(
      resolveEffectiveWriteTools({ choice: "all", ceiling: "non-destructive" }),
    ).toBe("non-destructive");
    expect(
      resolveEffectiveWriteTools({ choice: "non-destructive", ceiling: "all" }),
    ).toBe("non-destructive");
  });

  test("is idempotent when choice and ceiling match", () => {
    for (const level of MCP_WRITE_TOOLS_POLICIES) {
      expect(resolveEffectiveWriteTools({ choice: level, ceiling: level })).toBe(
        level,
      );
    }
  });
});

describe("writeToolsLevelsUpTo", () => {
  test("offers every level up to the ceiling, weakest first", () => {
    expect(writeToolsLevelsUpTo("none")).toEqual(["none"]);
    expect(writeToolsLevelsUpTo("non-destructive")).toEqual([
      "none",
      "non-destructive",
    ]);
    expect(writeToolsLevelsUpTo("all")).toEqual([...MCP_WRITE_TOOLS_POLICIES]);
  });
});
