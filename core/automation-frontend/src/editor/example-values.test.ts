import { describe, expect, it } from "bun:test";
import type { TriggerInfo } from "@checkstack/automation-common";
import type { VariableNode } from "@checkstack/ui";
import {
  attachExamples,
  exampleShortLabel,
  formatExample,
  lookupExample,
  resolveExampleValues,
  SCHEMA_EXAMPLE_LABEL,
} from "./example-values";

const values = {
  label: "from last run at X",
  kind: "last-run" as const,
  trigger: { payload: { severity: "high", nested: { count: 3 } } },
  artifacts: { open_issue: { issue: { key: "OPS-1" } } },
};

describe("lookupExample", () => {
  it("reads trigger payload and artifact fields", () => {
    expect(lookupExample({ ref: "trigger.payload.severity", values })).toBe("high");
    expect(lookupExample({ ref: "trigger.payload.nested.count", values })).toBe(3);
    expect(
      lookupExample({ ref: 'artifacts.open_issue.issue.key', values }),
    ).toBe("OPS-1");
    expect(lookupExample({ ref: "artifact.open_issue.issue.key", values })).toBe("OPS-1");
    expect(lookupExample({ ref: "trigger.payload.nope", values })).toBeUndefined();
  });
});

describe("formatExample", () => {
  it("formats leaves compactly", () => {
    expect(formatExample("a")).toBe('"a"');
    expect(formatExample(2)).toBe("2");
    expect(formatExample({})).toBe("{...}");
    expect(formatExample("x".repeat(100))?.length).toBeLessThanOrEqual(42);
  });
});

describe("attachExamples", () => {
  it("labels the nodes that have an example and keeps the rest", () => {
    const nodes: VariableNode[] = [
      {
        path: "trigger.payload",
        type: "object",
        children: [
          { path: "trigger.payload.severity", type: "string" },
          { path: "trigger.payload.unknown", type: "string" },
        ],
      },
    ];
    const [root] = attachExamples({ nodes, values });
    expect(root?.children?.[0]?.example).toBe('"high"');
    expect(root?.children?.[0]?.exampleLabel).toBe("from last run at X");
    expect(root?.children?.[1]?.example).toBeUndefined();
    expect(attachExamples({ nodes, values: undefined })).toBe(nodes);
  });
});

describe("resolveExampleValues", () => {
  const triggers = [
    {
      qualifiedId: "incident.created",
      payloadSchema: {
        type: "object",
        properties: { severity: { type: "string", enum: ["low", "high"] } },
      },
    },
  ] as unknown as TriggerInfo[];

  it("prefers the last real run", () => {
    const result = resolveExampleValues({
      result: {
        source: "last-run",
        runAt: new Date("2026-01-01T10:00:00Z"),
        trigger: { event: "e", payload: { severity: "low" } },
        artifacts: {},
      },
      events: ["incident.created"],
      triggers,
    });
    expect(result?.label).toContain("from last run at");
    expect(result?.trigger.payload).toEqual({ severity: "low" });
  });

  it("labels a picked run as such", () => {
    const result = resolveExampleValues({
      result: {
        source: "run",
        runAt: new Date("2026-01-01T10:00:00Z"),
        runId: "run-1",
        trigger: { event: "e", payload: { severity: "high" } },
        artifacts: {},
      },
      events: ["incident.created"],
      triggers,
    });
    expect(result?.kind).toBe("run");
    expect(result?.label).toContain("from run at");
    expect(result && exampleShortLabel({ values: result })).toBe("picked run");
  });

  it("falls back to the schema and says so", () => {
    const result = resolveExampleValues({
      result: undefined,
      events: ["incident.created"],
      triggers,
    });
    expect(result?.label).toBe(SCHEMA_EXAMPLE_LABEL);
    expect(result?.trigger.payload).toEqual({ severity: "low" });
  });

  it("returns nothing when there is no trigger to sample", () => {
    expect(resolveExampleValues({ result: undefined, events: [], triggers })).toBeUndefined();
  });
});
