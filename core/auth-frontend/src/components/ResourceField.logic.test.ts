import { describe, expect, it } from "bun:test";

import { resourceFieldMode, resourceHintOf, resourceNoun } from "./ResourceField.logic";

describe("ResourceField logic", () => {
  it("reads a well-formed x-resource hint and rejects others", () => {
    expect(resourceHintOf({ "x-resource": { type: "catalog.system", action: "manage", multiple: true } })).toEqual({
      type: "catalog.system" as never,
      action: "manage",
      multiple: true,
    });
    expect(resourceHintOf({ "x-resource": { type: "" } })).toBeUndefined();
    expect(resourceHintOf({})).toBeUndefined();
    expect(resourceHintOf({ "x-resource": { type: "slo.objective", action: "weird" } })?.action).toBe("read");
  });

  it("names the resource for people", () => {
    expect(resourceNoun("catalog.system")).toBe("system");
    expect(resourceNoun("healthcheck.healthCheck")).toBe("health check");
  });

  it("shows templates as templates and honours the person's choice", () => {
    expect(resourceFieldMode({ templatable: false, value: "{{ x }}", chosenTemplate: undefined })).toBe("pick");
    expect(resourceFieldMode({ templatable: true, value: "{{ x }}", chosenTemplate: undefined })).toBe("template");
    expect(resourceFieldMode({ templatable: true, value: "id", chosenTemplate: true })).toBe("template");
  });
});
