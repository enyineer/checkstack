import { describe, it, expect } from "bun:test";
import { TeamsConnectionSchema } from "./provider";
import { teamsPostMessageConfigSchema } from "./automations";

describe("teams config bounds", () => {
  const connection = { tenantId: "11111111-2222-3333-4444-555555555555", clientId: "c", clientSecret: "s" };
  it("accepts a valid connection", () => {
    expect(TeamsConnectionSchema.safeParse(connection).success).toBe(true);
    expect(TeamsConnectionSchema.safeParse({ ...connection, tenantId: "contoso.onmicrosoft.com" }).success).toBe(true);
  });
  it("rejects a tenant id that could alter the token url path", () => {
    expect(TeamsConnectionSchema.safeParse({ ...connection, tenantId: "a/b" }).success).toBe(false);
    expect(TeamsConnectionSchema.safeParse({ ...connection, tenantId: "a?b" }).success).toBe(false);
  });
  it("rejects an oversized client secret", () => {
    expect(TeamsConnectionSchema.safeParse({ ...connection, clientSecret: "x".repeat(4097) }).success).toBe(false);
  });
  it("bounds the post message action", () => {
    const base = { connectionId: "c", teamId: "t", channelId: "ch", body: "hi" };
    expect(teamsPostMessageConfigSchema.safeParse(base).success).toBe(true);
    expect(teamsPostMessageConfigSchema.safeParse({ ...base, body: "x".repeat(28_001) }).success).toBe(false);
    expect(teamsPostMessageConfigSchema.safeParse({ ...base, title: "x".repeat(513) }).success).toBe(false);
  });
});
