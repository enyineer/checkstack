import { describe, expect, it } from "bun:test";
import type { AutomationTemplate } from "@checkstack/automation-common";
import {
  deriveTemplateNeeds,
  resolveTemplateInfos,
  type ConnectionDirectory,
} from "./template-requirements";

const JIRA = "integration-jira.jira";
const AI = "ai.openai-compatible";

function tmpl({
  id,
  actions,
  event = "core.degraded",
}: {
  id: string;
  actions: string[];
  event?: string;
}): AutomationTemplate {
  return {
    id,
    name: id,
    description: "d",
    category: "Test",
    ownerPluginId: "core",
    definition: {
      name: id,
      triggers: [{ event }],
      conditions: [],
      // Nested under a choose so the walk into branches is covered.
      actions: [
        {
          choose: [
            {
              when: "true",
              sequence: actions.map((action, index) => ({
                id: `a${index}`,
                action,
                config: {},
                enabled: true,
                continue_on_error: false,
              })),
            },
          ],
        },
      ],
      mode: "single",
      concurrency_scope: "automation",
      max_runs: 10,
    },
  };
}

const registries = {
  triggerRegistry: {
    getTrigger: (id: string) =>
      id === "integration-jira.issue_created"
        ? ({ connectionProviderId: JIRA } as never)
        : undefined,
  },
  actionRegistry: {
    getAction: (id: string) =>
      ({
        "integration-jira.create_issue": { connectionProviderId: JIRA },
        "integration-jira.add_comment": { connectionProviderId: JIRA },
        "automation.ai_analyze": { connectionProviderId: AI },
        "automation.notify_user": {},
      })[id] as never,
  },
};

function directory({
  connected,
  names = new Map([[JIRA, "Jira"]]),
}: {
  connected: string[];
  names?: Map<string, string> | "fail";
}): ConnectionDirectory & { lookups: string[] } {
  const lookups: string[] = [];
  return {
    lookups,
    providerNames: async () => {
      if (names === "fail") throw new Error("integration plugin unavailable");
      return names;
    },
    hasConnection: async (providerId) => {
      lookups.push(providerId);
      return connected.includes(providerId);
    },
  };
}

describe("deriveTemplateNeeds", () => {
  it("derives one connection need per provider used by an action or trigger", () => {
    const needs = deriveTemplateNeeds({
      template: tmpl({
        id: "t",
        event: "integration-jira.issue_created",
        actions: [
          "automation.ai_analyze",
          "integration-jira.create_issue",
          "integration-jira.add_comment",
          "automation.notify_user",
        ],
      }),
      ...registries,
    });
    expect(needs).toEqual([
      { kind: "connection", id: AI },
      { kind: "connection", id: JIRA },
    ]);
  });

  it("needs nothing when only built-in primitives are used", () => {
    const needs = deriveTemplateNeeds({
      template: tmpl({ id: "t", actions: ["automation.notify_user"] }),
      ...registries,
    });
    expect(needs).toEqual([]);
  });
});

describe("resolveTemplateInfos", () => {
  const needsOf = (template: AutomationTemplate) =>
    deriveTemplateNeeds({ template, ...registries });

  it("marks met requirements, links the setup page and sorts ready templates first", async () => {
    const dir = directory({ connected: [JIRA] });
    const infos = await resolveTemplateInfos({
      templates: [
        tmpl({ id: "ai", actions: ["automation.ai_analyze"] }),
        tmpl({ id: "jira", actions: ["integration-jira.create_issue"] }),
        tmpl({ id: "plain", actions: ["automation.notify_user"] }),
      ],
      needsOf,
      directory: dir,
    });
    expect(infos.map((i) => [i.id, i.ready])).toEqual([
      ["jira", true],
      ["plain", true],
      ["ai", false],
    ]);
    expect(infos[0]?.requirements).toEqual([
      {
        kind: "connection",
        id: JIRA,
        label: "Jira connection",
        satisfied: true,
        setupPath: `/settings/integrations/provider/${JIRA}`,
      },
    ]);
    // An unknown provider name falls back to a readable label.
    expect(infos[2]?.requirements[0]).toMatchObject({
      label: "Openai compatible connection",
      satisfied: false,
    });
    // Each distinct provider is looked up once.
    expect(dir.lookups.toSorted()).toEqual([AI, JIRA]);
  });

  it("degrades to unsatisfied requirements when the integration reads fail", async () => {
    const infos = await resolveTemplateInfos({
      templates: [tmpl({ id: "jira", actions: ["integration-jira.create_issue"] })],
      needsOf,
      directory: {
        providerNames: async () => {
          throw new Error("down");
        },
        hasConnection: async () => {
          throw new Error("down");
        },
      },
    });
    expect(infos[0]).toMatchObject({
      ready: false,
      requirements: [{ id: JIRA, label: "Jira connection", satisfied: false }],
    });
  });

  it("makes no integration reads when no template needs anything", async () => {
    const dir = directory({ connected: [], names: "fail" });
    const infos = await resolveTemplateInfos({
      templates: [tmpl({ id: "plain", actions: ["automation.notify_user"] })],
      needsOf,
      directory: dir,
    });
    expect(infos).toMatchObject([{ id: "plain", ready: true, requirements: [] }]);
    expect(dir.lookups).toEqual([]);
  });
});
