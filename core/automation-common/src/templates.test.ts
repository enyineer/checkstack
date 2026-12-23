import { describe, expect, it } from "bun:test";
import {
  defineAutomationTemplate,
  findAutomationTemplate,
  qualifiedCapabilityId,
  toAutomationTemplate,
} from "./templates";

const valid = {
  id: "notify-on-outage",
  label: "Notify on outage",
  description: "Notifies someone.",
  category: "Alerting",
  definition: {
    name: "Notify on outage",
    triggers: [{ event: "healthcheck.system_degraded" }],
    actions: [{ id: "log_it", action: "automation.log", config: { message: "x" } }],
  },
};

describe("defineAutomationTemplate", () => {
  it("returns a valid template unchanged", () => {
    expect(defineAutomationTemplate(valid)).toBe(valid);
  });

  it("throws with the template id and every issue for a broken template", () => {
    expect(() =>
      defineAutomationTemplate({
        ...valid,
        label: "",
        definition: {
          ...valid.definition,
          // A `{{ }}`-wrapped condition fails at dispatch time; caught here.
          conditions: ["{{ trigger.payload.x }}"],
        },
      }),
    ).toThrow(/Automation template "notify-on-outage" is invalid: label: .*conditions/);
  });
});

describe("qualifiedCapabilityId", () => {
  it("qualifies a local id with the owning plugin id", () => {
    expect(
      qualifiedCapabilityId({ pluginMetadata: { pluginId: "healthcheck" }, id: "system_degraded" }),
    ).toBe("healthcheck.system_degraded");
  });
});

describe("toAutomationTemplate", () => {
  it("serves the label as the name and keeps the legacy ids of a moved template", () => {
    const parsed = toAutomationTemplate({
      template: {
        ...valid,
        id: "healthcheck.notify-on-outage",
        legacyIds: ["automation.notify-on-outage"],
      },
      ownerPluginId: "healthcheck",
    });
    expect(parsed).toMatchObject({
      name: "Notify on outage",
      description: "Notifies someone.",
      ownerPluginId: "healthcheck",
    });
    expect("label" in parsed).toBe(false);
    expect(parsed.legacyIds).toEqual(["automation.notify-on-outage"]);
  });
});

describe("findAutomationTemplate", () => {
  const templates = [
    { id: "healthcheck.page", legacyIds: ["automation.page"] },
    { id: "healthcheck.other" },
  ];

  it("finds by current id, then by a legacy id a moved template keeps", () => {
    expect(findAutomationTemplate({ templates, id: "healthcheck.other" })?.id).toBe(
      "healthcheck.other",
    );
    expect(findAutomationTemplate({ templates, id: "automation.page" })?.id).toBe(
      "healthcheck.page",
    );
    expect(findAutomationTemplate({ templates, id: "nope" })).toBeUndefined();
  });
});
