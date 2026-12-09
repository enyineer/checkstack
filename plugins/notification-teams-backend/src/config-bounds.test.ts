import { describe, it, expect } from "bun:test";
import { teamsConfigSchemaV1 } from "./index";
describe("notification-teams-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(teamsConfigSchemaV1.safeParse({ tenantId: "11111111-2222-3333-4444-555555555555", clientId: "c", clientSecret: "s" }).success).toBe(true);
  });
  it("admin rejects a tenant id with path characters", () => {
    expect(teamsConfigSchemaV1.safeParse({ tenantId: "../evil", clientId: "c", clientSecret: "s" }).success).toBe(false);
  });
  it("admin rejects an oversized client secret", () => {
    expect(teamsConfigSchemaV1.safeParse({ tenantId: "t.example.com", clientId: "c", clientSecret: "x".repeat(4097) }).success).toBe(false);
  });
});
