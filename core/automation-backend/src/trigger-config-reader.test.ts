import { describe, it, expect } from "bun:test";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { createTriggerConfigReader } from "./trigger-config-reader";
import type { LoadedAutomation } from "./dispatch/types";

function automation({
  id,
  triggers,
}: {
  id: string;
  triggers: Array<{ event: string; id?: string; config?: Record<string, unknown> }>;
}): LoadedAutomation {
  return {
    id,
    name: id,
    status: "enabled",
    runAs: "app-1",
    definition: AutomationDefinitionSchema.parse({
      name: id,
      triggers,
      actions: [],
      mode: "single",
    }),
  };
}

describe("createTriggerConfigReader", () => {
  it("returns only trigger declarations whose event is requested", async () => {
    const reader = createTriggerConfigReader({
      automationStore: {
        listEnabled: async () => [
          automation({
            id: "a1",
            triggers: [
              { event: "jira.issue_created", id: "created", config: { projectKey: "OPS" } },
              { event: "time.cron", config: { cronPattern: "* * * * *" } },
            ],
          }),
          automation({
            id: "a2",
            triggers: [{ event: "jira.issue_updated", config: { projectKey: "SUP" } }],
          }),
        ],
      },
    });

    const result = await reader.listEnabledTriggerConfigs({
      eventIds: ["jira.issue_created", "jira.issue_updated"],
    });

    expect(result).toEqual([
      {
        automationId: "a1",
        triggerId: "created",
        event: "jira.issue_created",
        config: { projectKey: "OPS" },
      },
      {
        automationId: "a2",
        triggerId: undefined,
        event: "jira.issue_updated",
        config: { projectKey: "SUP" },
      },
    ]);
  });

  it("short-circuits without a DB read when no event ids are requested", async () => {
    let calls = 0;
    const reader = createTriggerConfigReader({
      automationStore: {
        listEnabled: async () => {
          calls++;
          return [];
        },
      },
    });
    expect(await reader.listEnabledTriggerConfigs({ eventIds: [] })).toEqual([]);
    expect(calls).toBe(0);
  });
});
