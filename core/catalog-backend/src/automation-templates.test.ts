import { describe, expect, it } from "bun:test";
import { validateTemplateContributions } from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/catalog-common";
import { catalogAutomationTemplates } from "./automation-templates";
import { catalogTriggers, createCatalogActions } from "./automations";

const templates = catalogAutomationTemplates.map((template) => ({
  pluginId: pluginMetadata.pluginId,
  template,
}));

/** This plugin's capabilities; validation only reads the definitions. */
const catalogContribution = {
  pluginId: pluginMetadata.pluginId,
  entityTriggers: catalogTriggers,
  actions: createCatalogActions({
    entityService: {} as never,
    cache: {} as never,
    isManagedInGit: async () => false,
    broadcastChanged: async () => {},
  }),
};

describe("catalog automation templates", () => {
  // scripts/automation-templates.test.ts validates it with the real incident
  // outcome; on its own the catalog only lacks that outcome.
  it("is withheld until the incident plugin contributes its outcome", async () => {
    const result = await validateTemplateContributions({
      templates,
      contributions: [catalogContribution],
    });
    expect(result.invalid.map((i) => [i.template.id, i.issues])).toEqual([]);
    expect(result.unavailable.map((u) => [u.template.id, u.missing])).toEqual([
      ["catalog.record-last-incident-on-systems", ["incident.incident_opened"]],
    ]);
  });
});
