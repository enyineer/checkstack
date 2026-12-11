import { describe, expect, it } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import {
  DEFAULT_MCP_OAUTH_SETTINGS,
  MCP_WRITE_TOOLS_POLICIES,
  OAUTH_TOKEN_TTL_BOUNDS,
  mcpOAuthSettings,
  mcpOAuthSettingsSchema,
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

  it("serves the form hints: durations, labelled enum and sections", () => {
    expect(props.dcrRateLimitWindowSeconds["x-duration"]).toMatchObject({ storedAs: "s" });
    expect(Object.keys(props.writeTools["x-enum-labels"] as object)).toEqual([
      ...MCP_WRITE_TOOLS_POLICIES,
    ]);
    const root = toJsonSchema(mcpOAuthSettingsSchema) as { "x-sections"?: Array<{ id: string }> };
    expect(root["x-sections"]?.map((section) => section.id)).toEqual([
      "server",
      "registration",
      "tokens",
    ]);
  });

  it("rejects an unknown write-tools policy in the update procedure", () => {
    const input = mcpOAuthSettings.procedures.setMcpOAuthSettings["~orpc"].inputSchema;
    expect(input?.["~standard"].validate({ writeTools: "everything" })).toMatchObject({
      issues: expect.any(Array),
    });
    expect(input?.["~standard"].validate({ writeTools: "none" })).not.toHaveProperty("issues");
  });
});
