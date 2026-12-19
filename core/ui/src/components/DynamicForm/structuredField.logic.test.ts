import { describe, expect, it } from "bun:test";
import {
  describeProblemPath,
  formatStructured,
  parseStructured,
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

describe("schemaProblems", () => {
  it("turns JSON pointers into paths with array indexes", () => {
    expect(
      schemaProblems({
        errors: [
          { instancePath: "/2/url", message: "must be string" },
          { instancePath: "", message: "must be array" },
          { instancePath: "/0", message: undefined },
        ],
      }),
    ).toEqual([
      { path: [2, "url"], message: "must be string" },
      { path: [], message: "must be array" },
      { path: [0], message: "is invalid" },
    ]);
    expect(schemaProblems({ errors: null })).toEqual([]);
  });

  it("describes a path with 1-based positions", () => {
    expect(describeProblemPath({ path: [2, "url"] })).toBe("#3 > url");
    expect(describeProblemPath({ path: [] })).toBe("");
  });
});
