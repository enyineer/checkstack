import { describe, expect, it } from "bun:test";
import { type AutomationTargetProvider } from "@checkstack/automation-backend-api";
import { collectOutcomeSpecs, validateTemplateContributions } from "@checkstack/automation-backend";

/** The catalog's `systems` dimension, as on a real instance (validation reads only its presence). */
const systemsProvider: AutomationTargetProvider = {
  dimension: "systems",
  label: "Systems",
  search: async () => [],
  describe: async () => [],
  resolveSystems: async ({ ids }) => ({ systemIds: [...ids], unknownIds: [] }),
  containsSystem: async ({ ids, systemId }) => ids.includes(systemId),
  assertReadable: async () => ({ unreadableIds: [] }),
  filterReadable: async ({ ids }) => [...ids],
};
import { pluginMetadata } from "@checkstack/slo-common";
import { sloAutomationTemplates } from "./automation-templates";
import { registerSloOutcomes } from "./automation-outcomes";

describe("SLO automation templates", () => {
  it("every template validates against this plugin's outcome and the platform primitives", async () => {
    const result = await validateTemplateContributions({
      templates: sloAutomationTemplates.map((template) => ({
        pluginId: pluginMetadata.pluginId,
        template,
      })),
      contributions: [
        {
          pluginId: pluginMetadata.pluginId,
          // Validation only reads the definitions; nothing executes.
          outcomes: collectOutcomeSpecs((outcomes) =>
            registerSloOutcomes({ outcomes, deps: {} as never }),
          ),
        },
        { pluginId: "catalog", targetProviders: [systemsProvider] },
      ],
    });
    expect(result.invalid.map((i) => [i.template.id, i.issues])).toEqual([]);
    expect(result.unavailable.map((u) => [u.template.id, u.missing])).toEqual([]);
    expect(result.valid.map((t) => t.id)).toEqual([
      "slo.warn-on-low-error-budget",
      "slo.track-low-error-budget-as-problem",
    ]);
  });
});
