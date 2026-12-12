import { describe, expect, it } from "bun:test";
import { validateTemplateContributions } from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/incident-common";
import { incidentAutomationTemplates } from "./automation-templates";
import { createIncidentActions, incidentTriggers } from "./automations";

describe("incident automation templates", () => {
  it("validates against this plugin's capabilities; health-check templates wait for that plugin", async () => {
    const result = await validateTemplateContributions({
      templates: incidentAutomationTemplates.map((template) => ({
        pluginId: pluginMetadata.pluginId,
        template,
      })),
      contributions: [
        {
          pluginId: pluginMetadata.pluginId,
          entityTriggers: incidentTriggers,
          // Validation only reads the definitions; nothing executes.
          actions: createIncidentActions({
            service: {} as never,
            getIncidentEntity: () => undefined as never,
            eventBus: {} as never,
          }),
        },
      ],
    });
    expect(result.invalid.map((i) => [i.template.id, i.issues])).toEqual([]);
    expect(result.valid.map((t) => t.id)).toEqual([
      "incident.ai-summarize-new-incident",
    ]);
    // Without the health-check plugin the auto-incident templates are withheld
    // (scripts/automation-templates.test.ts validates them with it).
    expect(
      result.unavailable.map((u) => [u.template.id, u.missing]),
    ).toEqual([
      [
        "incident.open-incident-on-sustained-outage",
        ["healthcheck.system_becomes_unhealthy"],
      ],
      ["incident.open-incident-on-flapping", ["healthcheck.system_becomes_unhealthy"]],
    ]);
  });

  it("the flapping template opens one incident per system, not a notification", () => {
    const flapping = incidentAutomationTemplates.find(
      (t) => t.id === "open-incident-on-flapping",
    );
    expect(flapping?.definition).toMatchObject({
      mode: "single",
      concurrency_scope: "context_key",
      actions: [
        { action: "incident.create", config: { dedupe_open_for_system: true } },
      ],
    });
  });
});
