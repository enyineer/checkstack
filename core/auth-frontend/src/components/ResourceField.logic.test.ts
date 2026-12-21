import { describe, expect, it } from "bun:test";

import {
  resourceFieldMode,
  resourceHintOf,
  resourceNoun,
  withinParentIdsOf,
} from "./ResourceField.logic";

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
    expect(resourceNoun({ label: "Health check" })).toBe("health check");
    // A type id is never parsed for a noun.
    expect(resourceNoun({ label: undefined })).toBe("resource");
  });

  it("shows templates as templates and honours the person's choice", () => {
    expect(resourceFieldMode({ templatable: false, value: "{{ x }}", chosenTemplate: undefined })).toBe("pick");
    expect(resourceFieldMode({ templatable: true, value: "{{ x }}", chosenTemplate: undefined })).toBe("template");
    expect(resourceFieldMode({ templatable: true, value: "id", chosenTemplate: true })).toBe("template");
  });

  it("reads the parent a within-field searches under from the sibling value", () => {
    const hint = resourceHintOf({
      "x-resource": { type: "healthcheck.healthcheck", action: "read", within: "systemId" },
    });
    expect(hint?.within).toBe("systemId");
    if (!hint) return;
    expect(withinParentIdsOf({ hint, formValues: { systemId: "sys-1" } })).toEqual(["sys-1"]);
    expect(withinParentIdsOf({ hint, formValues: { systemId: ["a", "", "b"] } })).toEqual(["a", "b"]);
    // Nothing is offered until the parent is picked.
    expect(withinParentIdsOf({ hint, formValues: {} })).toEqual([]);
    expect(withinParentIdsOf({ hint, formValues: { systemId: "" } })).toEqual([]);
    // A plain resource field searches the whole type.
    const plain = resourceHintOf({ "x-resource": { type: "catalog.system", action: "read" } });
    expect(plain && withinParentIdsOf({ hint: plain, formValues: { systemId: "x" } })).toBeUndefined();
  });
});
