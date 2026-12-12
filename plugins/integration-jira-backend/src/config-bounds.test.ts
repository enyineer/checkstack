import { describe, it, expect } from "bun:test";
import { getConfigMeta } from "@checkstack/backend-api";
import { JiraConnectionConfigSchema } from "./provider";
import { jiraCreateIssueConfigSchema, jiraSearchIssuesConfigSchema } from "./automations";

describe("jira config bounds", () => {
  const connection = {
    authMode: "cloud" as const,
    baseUrl: "https://acme.atlassian.net",
    email: "a@example.com",
    apiToken: "t",
  };
  it("accepts a valid connection and rejects an oversized url or token", () => {
    expect(JiraConnectionConfigSchema.safeParse(connection).success).toBe(true);
    expect(
      JiraConnectionConfigSchema.safeParse({ ...connection, baseUrl: `https://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
    expect(
      JiraConnectionConfigSchema.safeParse({ ...connection, apiToken: "x".repeat(4097) }).success,
    ).toBe(false);
  });
  it("create issue: bounds summary, description and field mappings", () => {
    const base = { connectionId: "c", projectKey: "OPS", issueTypeId: "1", summary: "s" };
    expect(jiraCreateIssueConfigSchema.safeParse(base).success).toBe(true);
    expect(jiraCreateIssueConfigSchema.safeParse({ ...base, summary: "x".repeat(256) }).success).toBe(false);
    expect(jiraCreateIssueConfigSchema.safeParse({ ...base, description: "x".repeat(32_768) }).success).toBe(false);
    expect(
      jiraCreateIssueConfigSchema.safeParse({
        ...base,
        fieldMappings: Array.from({ length: 101 }, () => ({ fieldKey: "f", value: "v" })),
      }).success,
    ).toBe(false);
  });
  it("create issue: keeps option resolver metadata after bounding", () => {
    const meta = getConfigMeta(jiraCreateIssueConfigSchema.shape.projectKey);
    expect(meta?.["x-options-resolver"]).toBeDefined();
  });
  it("search issues: bounds jql", () => {
    expect(jiraSearchIssuesConfigSchema.safeParse({ connectionId: "c", jql: "project = OPS" }).success).toBe(true);
    expect(jiraSearchIssuesConfigSchema.safeParse({ connectionId: "c", jql: "x".repeat(8193) }).success).toBe(false);
  });
});
