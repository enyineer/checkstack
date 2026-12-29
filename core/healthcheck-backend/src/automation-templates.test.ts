import { describe, expect, it } from "bun:test";
import { collectOutcomeSpecs, validateTemplateContributions } from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import { healthCheckAutomationTemplates } from "./automation-templates";
import {
  createHealthCheckActions,
  healthCheckTriggers,
  healthEntityTriggers,
} from "./automations";
import { registerHealthOutcomes } from "./automation-outcomes";

/** This plugin's outcomes; validation only reads the definitions. */
const healthOutcomes = () =>
  collectOutcomeSpecs((outcomes) =>
    registerHealthOutcomes({ outcomes, deps: {} as never }),
  );

describe("health-check automation templates", () => {
  it("validates against this plugin's capabilities; templates on other plugins' outcomes wait for them", async () => {
    const result = await validateTemplateContributions({
      templates: healthCheckAutomationTemplates.map((template) => ({
        pluginId: pluginMetadata.pluginId,
        template,
      })),
      contributions: [
        {
          pluginId: pluginMetadata.pluginId,
          triggers: healthCheckTriggers,
          entityTriggers: healthEntityTriggers,
          outcomes: healthOutcomes(),
          // Validation only reads the definitions; nothing executes.
          actions: createHealthCheckActions({
            service: {} as never,
            queueManager: {} as never,
            catalogClient: {} as never,
            emitHook: async () => {}, afterAssignmentToggle: async () => {},
          }),
        },
      ],
    });
    expect(result.invalid.map((i) => [i.template.id, i.issues])).toEqual([]);
    expect(result.valid.map((t) => t.id)).toEqual(["healthcheck.ai-severity-escalation"]);
    // Without the maintenance and incident plugins the re-check template is
    // withheld (scripts/automation-templates.test.ts validates it with them).
    expect(
      result.unavailable.map((u) => [u.template.id, u.missing.toSorted()]),
    ).toEqual([
      [
        "healthcheck.recheck-after-maintenance-or-incident",
        ["incident.incident_resolved", "maintenance.maintenance_ends"],
      ],
    ]);
  });

  it("keeps the former automation-backend id as a legacy id", () => {
    const legacy = healthCheckAutomationTemplates.flatMap((t) => t.legacyIds ?? []);
    expect(legacy).toEqual(["automation.ai-severity-escalation"]);
  });
});
