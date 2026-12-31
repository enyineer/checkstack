import { describe, expect, it } from "bun:test";
import type { AutomationTemplateInfo } from "@checkstack/automation-common";
import { groupTemplatesByCategory, needsLabel, templateGalleryRows } from "./templates.logic";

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
  const ai = { kind: "connection", id: "ai.x", label: "AI connection" } as const;
  const jira = { kind: "connection", id: "jira.x", label: "Jira connection" } as const;

  it("says what it uses when everything is set up", () => {
    expect(
      needsLabel({
        template: { requirements: [{ ...jira, satisfied: true }, { ...ai, satisfied: true }] },
      }),
    ).toBe("Uses your Jira connection and AI connection");
  });

  it("says only what is missing when something is", () => {
    expect(
      needsLabel({
        template: { requirements: [{ ...ai, satisfied: true }, { ...jira, satisfied: false }] },
      }),
    ).toBe("Needs a Jira connection");
    expect(
      needsLabel({ template: { requirements: [{ ...ai, satisfied: false }] } }),
    ).toBe("Needs an AI connection");
  });

  it("is undefined when nothing is needed", () => {
    expect(needsLabel({ template: { requirements: [] } })).toBeUndefined();
  });
});

describe("templateGalleryRows", () => {
  it("puts the categories with one template into one grid", () => {
    // Regression: each of them had a row of its own that was two thirds empty.
    const categories = groupTemplatesByCategory({
      templates: [
        info({ id: "a", category: "Catalog" }),
        info({ id: "b", category: "Incidents" }),
        info({ id: "c", category: "Incidents" }),
        info({ id: "d", category: "Health" }),
      ],
    });
    const rows = templateGalleryRows({ categories });
    expect(rows.map((row) => row.map(([category]) => category))).toEqual([
      ["Catalog", "Health"],
      ["Incidents"],
    ]);
  });
});
