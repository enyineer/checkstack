import { describe, expect, it } from "bun:test";

import type { JsonSchema } from "./types";
import {
  changedAdvancedLabels,
  describeFormPart,
  errorForField,
  issuesForField,
  hasErrorIn,
  layoutForm,
} from "./formLayout.logic";

const schema: JsonSchema = {
  type: "object",
  "x-sections": [
    { id: "target", title: "What to check" },
    { id: "timing", title: "Timing", description: "How often" },
    { id: "empty", title: "Never used" },
  ],
  properties: {
    loose: { type: "string" },
    timeout: { type: "number", "x-section": "timing", "x-advanced": true, default: 5000, title: "Timeout" },
    url: { type: "string", "x-section": "target", "x-order": 2 },
    method: { type: "string", "x-section": "target", "x-order": 1 },
    interval: { type: "number", "x-section": "timing" },
    hidden: { type: "string", "x-section": "target", "x-hidden": true },
    body: {
      type: "string",
      "x-section": "target",
      "x-hidden-when": { method: ["GET"] },
    },
  },
};

describe("layoutForm", () => {
  it("groups by declared sections, orders by x-order and moves advanced fields", () => {
    const sections = layoutForm({ schema, values: { method: "GET" } });
    expect(sections.map((section) => section.id)).toEqual([undefined, "target", "timing"]);
    expect(sections[0].fields.map((field) => field.key)).toEqual(["loose"]);
    expect(sections[1].fields.map((field) => field.key)).toEqual(["method", "url"]);
    expect(sections[2].fields.map((field) => field.key)).toEqual(["interval"]);
    expect(sections[2].advanced.map((field) => field.key)).toEqual(["timeout"]);
  });

  it("shows conditionally hidden fields when their condition is not met", () => {
    const sections = layoutForm({ schema, values: { method: "POST" } });
    expect(sections[1].fields.map((field) => field.key)).toContain("body");
  });

  it("puts every field in one untitled section without x-sections", () => {
    const sections = layoutForm({
      schema: { type: "object", properties: { a: { type: "string" }, b: { type: "string" } } },
      values: {},
    });
    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBeUndefined();
  });
});

describe("changedAdvancedLabels", () => {
  const advanced = [{ key: "timeout", propSchema: schema.properties!.timeout }];
  it("names advanced values that differ from the default", () => {
    expect(changedAdvancedLabels({ advanced, values: { timeout: 9000 } })).toEqual(["Timeout"]);
    expect(changedAdvancedLabels({ advanced, values: { timeout: 5000 } })).toEqual([]);
    expect(changedAdvancedLabels({ advanced, values: {} })).toEqual([]);
  });
});

describe("errors", () => {
  it("finds an exact or nested error and reports a section with one", () => {
    const errors = { "headers.0.key": "Key is required." };
    expect(errorForField({ key: "headers", errors })).toBe("Key is required.");
    expect(errorForField({ key: "url", errors })).toBeUndefined();
    expect(
      hasErrorIn({ fields: [{ key: "headers", propSchema: { type: "array" } }], errors }),
    ).toBe(true);
  });
});

describe("form parts", () => {
  const split: JsonSchema = {
    type: "object",
    properties: {
      url: { type: "string", minLength: 1 },
      timeout: { type: "number", default: 5000 },
      method: { type: "string" },
      proxy: { type: "string", "x-advanced": true },
    },
    required: ["url", "timeout"],
  };
  const keys = (part: "essential" | "rest") =>
    layoutForm({ schema: split, values: {}, part }).flatMap((section) => [
      ...section.fields.map((field) => field.key),
      ...section.advanced.map((field) => `advanced:${field.key}`),
    ]);

  it("essential holds only the required fields without a default", () => {
    expect(keys("essential")).toEqual(["url"]);
  });

  it("rest holds everything else, flat (no nested More options)", () => {
    expect(keys("rest")).toEqual(["timeout", "method", "proxy"]);
  });

  it("describes the rest part: changed values and errors", () => {
    expect(describeFormPart({ schema: split, values: { url: "", timeout: 5000 }, part: "rest" })).toEqual({
      fieldCount: 3,
      changed: [],
      hasErrors: false,
    });
    const changed = describeFormPart({ schema: split, values: { url: "x", timeout: 9000, method: "POST" }, part: "rest" });
    expect(changed.changed).toEqual(["Timeout", "Method"]);
    // A missing required URL is an essential error, not a rest one.
    expect(describeFormPart({ schema: split, values: {}, part: "rest" }).hasErrors).toBe(false);
    expect(describeFormPart({ schema: split, values: {}, part: "essential" }).hasErrors).toBe(true);
  });
});

describe("issuesForField", () => {
  const errors = {
    steps: "Fix the steps",
    "steps.1.url": "Enter a full URL",
    "steps.0.headers.accept": "Required",
    "other.0.x": "not mine",
    stepsExtra: "not mine either",
  };

  it("returns the field's own problems with paths relative to the field", () => {
    expect(issuesForField({ key: "steps", errors })).toEqual([
      { path: [], message: "Fix the steps" },
      { path: [1, "url"], message: "Enter a full URL" },
      { path: [0, "headers", "accept"], message: "Required" },
    ]);
  });

  it("is empty without errors or matches", () => {
    expect(issuesForField({ key: "steps", errors: undefined })).toEqual([]);
    expect(issuesForField({ key: "nothing", errors })).toEqual([]);
  });
});
