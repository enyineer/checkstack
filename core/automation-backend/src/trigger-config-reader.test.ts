import { describe, it, expect } from "bun:test";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import type { RunAsAccess } from "@checkstack/automation-backend-api";
import { gatedTriggerRegistry, WATCH_RULE } from "./automation-writes.test-fakes";
import { createTriggerRegistry } from "./trigger-registry";
import { createTriggerConfigReader } from "./trigger-config-reader";
import type { LoadedAutomation } from "./dispatch/types";

function automation({
  id,
  triggers,
  runAs = "app-1",
}: {
  id: string;
  runAs?: string | null;
  triggers: Array<{ event: string; id?: string; config?: Record<string, unknown> }>;
}): LoadedAutomation {
  return {
    id,
    name: id,
    status: "enabled",
    runAs,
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
      triggerRegistry: createTriggerRegistry(),
      resolveRunAsAccess: async () => {},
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
      triggerRegistry: createTriggerRegistry(),
      resolveRunAsAccess: async () => {},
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

  describe("a trigger that needs an access rule", () => {
    const read = async (
      resolveRunAsAccess: (id: string) => Promise<RunAsAccess | undefined>,
    ) => {
      const triggers = [{ event: "test.watched" }];
      const found = await createTriggerConfigReader({
        automationStore: {
          listEnabled: async () => [
            automation({ id: "holds", triggers, runAs: "app-holds" }),
            automation({ id: "lacks", triggers, runAs: "app-lacks" }),
            automation({ id: "deleted", triggers, runAs: "app-deleted" }),
            automation({ id: "unset", triggers, runAs: null }),
          ],
        },
        triggerRegistry: gatedTriggerRegistry(),
        resolveRunAsAccess,
      }).listEnabledTriggerConfigs({ eventIds: ["test.watched"] });
      return found.map(({ automationId }) => automationId);
    };

    it("is reported only while the service account holds it", async () => {
      const accounts: Record<string, RunAsAccess> = {
        "app-holds": fakeRunAsAccess({ accessRules: [WATCH_RULE.qualifiedId] }),
        "app-lacks": fakeRunAsAccess({ accessRules: [] }),
      };
      expect(await read(async (id) => accounts[id])).toEqual(["holds"]);
    });

    it("does not read a failed lookup as nothing to watch", async () => {
      await expect(
        read(async () => {
          throw new Error("auth is down");
        }),
      ).rejects.toThrow("auth is down");
    });
  });
});
