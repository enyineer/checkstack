import { describe, expect, it } from "bun:test";
import type { AutomationTemplateInfo } from "@checkstack/automation-common";
import { groupTemplatesByCategory, needsLabel } from "./templates.logic";

function info(over: Partial<AutomationTemplateInfo> & { id: string }): AutomationTemplateInfo {
  return {
    name: over.id,
    description: "d",
    category: "Alerting",
    ownerPluginId: "healthcheck",
    definition: {
      name: over.id,
      triggers: [{ event: "healthcheck.system_degraded" }],
      conditions: [],
      actions: [],
      mode: "single",
      concurrency_scope: "automation",
      max_runs: 10,
    },
    requirements: [],
    ready: true,
    ...over,
  };
}

describe("groupTemplatesByCategory", () => {
  it("groups in served order, so categories with ready templates come first", () => {
    const grouped = groupTemplatesByCategory({
      templates: [
        info({ id: "a", category: "Alerting" }),
        info({ id: "b", category: "Incident response" }),
        info({ id: "c", category: "Alerting", ready: false }),
      ],
    });
    expect(grouped.map(([category, items]) => [category, items.map((i) => i.id)])).toEqual([
      ["Alerting", ["a", "c"]],
      ["Incident response", ["b"]],
    ]);
  });
});

describe("needsLabel", () => {
  it("lists every requirement", () => {
    expect(
      needsLabel({
        template: {
          requirements: [
            { kind: "connection", id: "ai.x", label: "AI connection", satisfied: true },
            { kind: "connection", id: "jira.x", label: "Jira connection", satisfied: false },
          ],
        },
      }),
    ).toBe("Needs: AI connection, Jira connection");
  });

  it("is undefined when nothing is needed", () => {
    expect(needsLabel({ template: { requirements: [] } })).toBeUndefined();
  });
});
