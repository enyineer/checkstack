import { describe, expect, it } from "bun:test";
import type { ErrorObject } from "ajv";
import {
  formatStructured,
  parseStructured,
  problemLine,
  schemaProblems,
} from "./structuredField.logic";

describe("formatStructured", () => {
  it("writes JSON and YAML and starts an unset field from the empty stub", () => {
    expect(formatStructured({ value: [{ type: "request" }], format: "json" })).toBe(
      '[\n  {\n    "type": "request"\n  }\n]',
    );
    expect(formatStructured({ value: [{ type: "request" }], format: "yaml" })).toBe(
      "- type: request",
    );
    expect(formatStructured({ value: undefined, format: "json", empty: [] })).toBe("[]");
  });
});

describe("parseStructured", () => {
  it("parses valid JSON and YAML to the same value", () => {
    const json = parseStructured({ text: '[{"type":"request","n":1}]', format: "json" });
    const yaml = parseStructured({ text: "- type: request\n  n: 1", format: "yaml" });
    expect(json).toEqual({ ok: true, value: [{ type: "request", n: 1 }] });
    expect(yaml).toEqual(json);
  });

  it("reports JSON syntax errors with a line and column", () => {
    const result = parseStructured({ text: '{\n  "a": 1,\n  "b": }', format: "json" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message.startsWith("Invalid JSON")).toBe(true);
      expect(result.line).toBe(3);
      expect(typeof result.column).toBe("number");
    }
  });

  it("reports YAML syntax errors with a position", () => {
    const result = parseStructured({ text: "a: 1\nb: [1, 2", format: "yaml" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message.startsWith("Invalid YAML")).toBe(true);
      expect(result.line).toBeGreaterThan(0);
    }
  });
});

const steps = {
  type: "array",
  title: "Steps",
  items: { type: "object", properties: { url: { type: "string", title: "URL" } }, required: ["url"] },
} as const;

describe("schemaProblems", () => {
  const error = (part: Partial<ErrorObject>): ErrorObject => ({
    keyword: "type",
    schemaPath: "#",
    params: { type: "array" },
    instancePath: "",
    ...part,
  });

  it("turns validator errors into problems in people's words, by place", () => {
    const problems = schemaProblems({
      propSchema: steps as never,
      label: "Steps",
      errors: [
        error({ instancePath: "/2", keyword: "required", params: { missingProperty: "url" } }),
        error({}),
      ],
    });
    expect(problems).toEqual([
      { path: [2, "url"], message: "Enter a URL." },
      { path: [], message: "Enter a list." },
    ]);
    expect(problemLine({ problem: problems[0]!, propSchema: steps as never, label: "Steps" })).toBe(
      "Step 3, URL: enter a URL",
    );
    expect(schemaProblems({ errors: null, propSchema: steps as never, label: "Steps" })).toEqual([]);
  });
});
