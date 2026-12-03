import { describe, expect, it } from "bun:test";
import {
  createDefaultFilterRegistry,
  evaluateBoolean,
  parseCondition,
} from "@checkstack/template-engine";
import {
  applyFieldChange,
  applyOperatorChange,
  coerceTextValue,
  fieldValueKind,
  newFilterCondition,
  formatLiteral,
  operatorsForKind,
  parseFilterExpression,
  serializeFilterModel,
  type FilterBuilderModel,
} from "./filter-builder";

const filters = createDefaultFilterRegistry();

function evalFilter(src: string, payload: Record<string, unknown>): boolean {
  return evaluateBoolean(
    parseCondition(src),
    { trigger: { payload } },
    { filters },
  );
}

function parseOk(src: string): FilterBuilderModel {
  const result = parseFilterExpression(src);
  if (!result.ok) throw new Error(`expected ok, got: ${result.reason}`);
  return result.model;
}

describe("serializeFilterModel", () => {
  it("writes each operator as valid engine grammar", () => {
    const f = "trigger.payload.x";
    const cases: Array<[FilterBuilderModel["conditions"][number], string]> = [
      [{ field: f, operator: "equals", value: "a" }, `${f} == "a"`],
      [{ field: f, operator: "not_equals", value: 2 }, `${f} != 2`],
      [{ field: f, operator: "lt", value: 3 }, `${f} < 3`],
      [{ field: f, operator: "gte", value: 3 }, `${f} >= 3`],
      [{ field: f, operator: "contains", value: "db" }, `(${f} | contains("db"))`],
      [
        { field: f, operator: "not_contains", value: "db" },
        `!(${f} | contains("db"))`,
      ],
      [{ field: f, operator: "is_set" }, f],
      [{ field: f, operator: "is_not_set" }, `!${f}`],
      [
        { field: f, operator: "in", values: ["a", "b"] },
        `${f} == "a" || ${f} == "b"`,
      ],
      [
        { field: f, operator: "not_in", values: ["a", "b"] },
        `${f} != "a" && ${f} != "b"`,
      ],
    ];
    for (const [condition, expected] of cases) {
      const out = serializeFilterModel({
        combinator: "and",
        conditions: [condition],
      });
      expect(out).toBe(expected);
      // Must always be parseable by the real engine.
      expect(() => parseCondition(out)).not.toThrow();
    }
  });

  it("parenthesizes multi-value rows under the opposite combinator", () => {
    const out = serializeFilterModel({
      combinator: "and",
      conditions: [
        { field: "a", operator: "in", values: [1, 2] },
        { field: "b", operator: "equals", value: true },
      ],
    });
    expect(out).toBe("(a == 1 || a == 2) && b == true");
    const orOut = serializeFilterModel({
      combinator: "or",
      conditions: [
        { field: "a", operator: "not_in", values: [1, 2] },
        { field: "b", operator: "is_set" },
      ],
    });
    expect(orOut).toBe("(a != 1 && a != 2) || b");
  });

  it("skips incomplete rows and yields empty for no complete rows", () => {
    expect(
      serializeFilterModel({
        combinator: "and",
        conditions: [
          { field: "", operator: "equals", value: "x" },
          { field: "a", operator: "equals" },
          { field: "b", operator: "in", values: [] },
        ],
      }),
    ).toBe("");
  });

  it("escapes strings and writes negative numbers as coercible strings", () => {
    expect(formatLiteral('say "hi"\n')).toBe(String.raw`"say \"hi\"\n"`);
    expect(formatLiteral(-5)).toBe('"-5"');
    expect(formatLiteral(null)).toBe("null");
    const src = serializeFilterModel({
      combinator: "and",
      conditions: [{ field: "trigger.payload.t", operator: "lt", value: -5 }],
    });
    expect(evalFilter(src, { t: -10 })).toBe(true);
    expect(evalFilter(src, { t: 0 })).toBe(false);
  });
});

describe("parseFilterExpression", () => {
  it("treats an empty filter as an empty model", () => {
    expect(parseOk("   ")).toEqual({ combinator: "and", conditions: [] });
  });

  it("parses legacy hand-written filters", () => {
    expect(parseOk('trigger.payload.severity == "high"')).toEqual({
      combinator: "and",
      conditions: [
        { field: "trigger.payload.severity", operator: "equals", value: "high" },
      ],
    });
    expect(
      parseOk("trigger.payload.count >= 3 && !trigger.payload.muted"),
    ).toEqual({
      combinator: "and",
      conditions: [
        { field: "trigger.payload.count", operator: "gte", value: 3 },
        { field: "trigger.payload.muted", operator: "is_not_set" },
      ],
    });
  });

  it("merges same-field equality chains into is-one-of", () => {
    expect(parseOk("a == 'x' || a == 'y' || b == 1")).toEqual({
      combinator: "or",
      conditions: [
        { field: "a", operator: "in", values: ["x", "y"] },
        { field: "b", operator: "equals", value: 1 },
      ],
    });
    expect(parseOk("(a == 1 || a == 2) && c")).toEqual({
      combinator: "and",
      conditions: [
        { field: "a", operator: "in", values: [1, 2] },
        { field: "c", operator: "is_set" },
      ],
    });
  });

  it("normalises bracket access to the canonical templateRef form", () => {
    expect(parseOk('artifacts["jira.issue"].key == "X"').conditions[0]!.field).toBe(
      'artifacts["jira.issue"].key',
    );
    expect(parseOk('trigger.payload["sev"] == "X"').conditions[0]!.field).toBe(
      "trigger.payload.sev",
    );
  });

  it("refuses shapes the builder cannot represent", () => {
    for (const src of [
      "trigger.payload.a == var.b", // field-to-field
      "(a == 1 || b == 2) && c", // nested mixed group
      'a | upper == "X"', // arbitrary filter
      "a ? b : c", // ternary
      "true", // bare literal
      "a ==", // syntax error
      "{{ a }}", // template delimiters
    ]) {
      expect(parseFilterExpression(src).ok).toBe(false);
    }
  });
});

describe("round-trip", () => {
  const models: FilterBuilderModel[] = [
    {
      combinator: "and",
      conditions: [
        { field: "trigger.payload.severity", operator: "in", values: ["high", "critical"] },
        { field: "trigger.payload.title", operator: "not_contains", value: "test" },
        { field: "trigger.payload.count", operator: "gt", value: 2 },
      ],
    },
    {
      combinator: "or",
      conditions: [
        { field: "a", operator: "not_in", values: [1, 2] },
        { field: "b", operator: "contains", value: "x" },
        { field: "c", operator: "is_not_set" },
        { field: "d", operator: "equals", value: false },
      ],
    },
    {
      combinator: "and",
      conditions: [{ field: "a", operator: "in", values: ["x", "y"] }],
    },
  ];

  it("serialize → parse → serialize is text-stable and model-stable", () => {
    for (const model of models) {
      const text = serializeFilterModel(model);
      const reparsed = parseOk(text);
      expect(reparsed).toEqual(model);
      expect(serializeFilterModel(reparsed)).toBe(text);
    }
  });

  it("legacy filters keep their meaning after a builder round-trip", () => {
    const legacy = [
      'trigger.payload.severity == "high" && trigger.payload.count > 1',
      "trigger.payload.a == 1 || trigger.payload.a == 2",
      '!(trigger.payload.tags | contains("noisy"))',
    ];
    const payloads: Array<Record<string, unknown>> = [
      { severity: "high", count: 2, a: 1, tags: ["x"] },
      { severity: "low", count: 5, a: 3, tags: ["noisy"] },
      {},
    ];
    for (const src of legacy) {
      const rewritten = serializeFilterModel(parseOk(src));
      for (const payload of payloads) {
        expect(evalFilter(rewritten, payload)).toBe(evalFilter(src, payload));
      }
    }
  });
});

describe("operator selection", () => {
  it("derives the kind from type + enum", () => {
    expect(fieldValueKind({ type: "string", enumValues: ["a"] })).toBe("enum");
    expect(fieldValueKind({ type: "boolean" })).toBe("boolean");
    expect(fieldValueKind({ type: "integer" })).toBe("number");
    expect(fieldValueKind({ type: "array<string>" })).toBe("array");
    expect(fieldValueKind({ type: "string" })).toBe("string");
  });

  it("offers comparators only where they make sense", () => {
    expect(operatorsForKind("number")).toContain("gt");
    expect(operatorsForKind("string")).not.toContain("gt");
    expect(operatorsForKind("array")).toEqual([
      "contains",
      "not_contains",
      "is_set",
      "is_not_set",
    ]);
  });
});

describe("row editing helpers", () => {
  it("keeps operator + value when the field kind is unchanged", () => {
    expect(
      applyFieldChange({
        condition: { field: "a", operator: "contains", value: "x" },
        field: "b",
        previousKind: "string",
        nextKind: "string",
      }),
    ).toEqual({ field: "b", operator: "contains", value: "x" });
  });

  it("resets an inapplicable operator and the operand on a kind change", () => {
    expect(
      applyFieldChange({
        condition: { field: "a", operator: "contains", value: "x" },
        field: "n",
        previousKind: "string",
        nextKind: "number",
      }),
    ).toEqual({ field: "n", operator: "equals" });
  });

  it("carries operands across operator arities", () => {
    expect(
      applyOperatorChange({
        condition: { field: "a", operator: "equals", value: "x" },
        operator: "in",
      }),
    ).toEqual({ field: "a", operator: "in", values: ["x"] });
    expect(
      applyOperatorChange({
        condition: { field: "a", operator: "in", values: ["x", "y"] },
        operator: "not_equals",
      }),
    ).toEqual({ field: "a", operator: "not_equals", value: "x" });
    expect(
      applyOperatorChange({
        condition: { field: "a", operator: "equals", value: "x" },
        operator: "is_set",
      }),
    ).toEqual({ field: "a", operator: "is_set" });
  });

  it("coerces typed values by kind", () => {
    expect(coerceTextValue({ text: "42", kind: "number" })).toBe(42);
    expect(coerceTextValue({ text: "", kind: "number" })).toBeUndefined();
    expect(coerceTextValue({ text: "4x", kind: "number" })).toBe("4x");
    expect(coerceTextValue({ text: "42", kind: "string" })).toBe("42");
  });

  it("a new row is incomplete and serializes to nothing", () => {
    expect(
      serializeFilterModel({
        combinator: "and",
        conditions: [newFilterCondition()],
      }),
    ).toBe("");
  });
});
