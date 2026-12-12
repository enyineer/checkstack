import { describe, expect, it } from "bun:test";
import {
  collectOutcomeSpecs,
  validateTemplateContributions,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/maintenance-common";
import {
  extendMaintenanceToDependentSystem,
  maintenanceAutomationTemplates,
} from "./automation-templates";
import { createMaintenanceActions, maintenanceTriggers } from "./automations";
import { registerMaintenanceOutcomes } from "./automation-outcomes";

describe("maintenance automation templates", () => {
  it("every template validates against this plugin's triggers and actions", async () => {
    const result = await validateTemplateContributions({
      templates: maintenanceAutomationTemplates.map((template) => ({
        pluginId: pluginMetadata.pluginId,
        template,
      })),
      contributions: [
        {
          pluginId: pluginMetadata.pluginId,
          entityTriggers: maintenanceTriggers,
          outcomes: collectOutcomeSpecs((outcomes) =>
            registerMaintenanceOutcomes({ outcomes, deps: {} as never }),
          ),
          // Validation only reads the definitions; nothing executes.
          actions: createMaintenanceActions({
            service: {} as never,
            entityHandle: {} as never,
          }),
        },
      ],
    });
    expect(result.invalid.map((i) => [i.template.id, i.issues])).toEqual([]);
    expect(result.unavailable.map((u) => [u.template.id, u.missing])).toEqual([]);
    expect(result.valid.map((t) => t.id)).toEqual([
      "maintenance.extend-maintenance-to-dependent-system",
    ]);
  });

  it("never re-triggers itself on the window it creates", () => {
    const { definition } = extendMaintenanceToDependentSystem;
    // The trigger is about windows on the upstream system only and skips a
    // window that already covers the dependent system; the window the
    // template creates covers only the dependent system.
    expect(definition.triggers).toEqual([
      expect.objectContaining({
        event: "maintenance.maintenance_starts",
        target: { systems: ["REPLACE_UPSTREAM_SYSTEM"] },
        filter: "!(trigger.payload.systemIds | contains('REPLACE_DEPENDENT_SYSTEM'))",
      }),
    ]);
    expect(definition.actions?.[0]).toMatchObject({
      action: "maintenance.create",
      config: { systemIds: ["REPLACE_DEPENDENT_SYSTEM"] },
    });
  });
});
