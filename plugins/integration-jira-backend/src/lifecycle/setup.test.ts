import { describe, it, expect } from "bun:test";
import { listWatches } from "./setup";

describe("listWatches", () => {
  it("derives distinct (connection, project) watches from enabled Jira trigger configs", async () => {
    let requested: ReadonlyArray<string> = [];
    const watches = await listWatches({
      triggerConfigs: {
        listEnabledTriggerConfigs: async ({ eventIds }) => {
          requested = eventIds;
          return [
            { automationId: "a1", event: "integration-jira.issue_matched", config: { connectionId: "c1", projectKey: "OPS" } },
            { automationId: "a1", event: "integration-jira.issue_unmatched", config: { connectionId: "c1", projectKey: "ops" } },
            { automationId: "a2", event: "integration-jira.issue_created", config: { connectionId: "c2", projectKey: "SUP" } },
            // A half-filled editor draft is ignored.
            { automationId: "a3", event: "integration-jira.issue_created", config: { connectionId: "c1" } },
          ];
        },
      },
    });

    expect(requested).toContain("integration-jira.issue_created");
    expect(requested).toHaveLength(7);
    expect(watches).toEqual([
      { connectionId: "c1", projectKey: "OPS" },
      { connectionId: "c2", projectKey: "SUP" },
    ]);
  });
});
