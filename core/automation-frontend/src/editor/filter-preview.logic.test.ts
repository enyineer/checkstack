import { describe, expect, it } from "bun:test";
import {
  describePreviewResult,
  evaluateFilterAgainstSample,
  filterSampleFor,
  flattenSampleValues,
  formatSampleValue,
  sampleEventPayload,
} from "./filter-preview.logic";

const schema = {
  type: "object",
  properties: {
    title: { type: "string" },
    severity: { enum: ["critical", "minor"] },
    count: { type: "integer" },
    open: { type: "boolean" },
    system: {
      type: "object",
      properties: { name: { type: "string" } },
    },
    tags: { type: "array", items: { type: "string" } },
    at: { type: "string", format: "date-time" },
  },
};

describe("sampleEventPayload", () => {
  it("fills every field, not only required ones", () => {
    expect(sampleEventPayload(schema)).toEqual({
      title: "example",
      severity: "critical",
      count: 1,
      open: true,
      system: { name: "example" },
      tags: ["example"],
      at: "2026-01-01T12:00:00.000Z",
    });
  });
  it("prefers default, then examples, then enum", () => {
    expect(
      sampleEventPayload({
        type: "object",
        properties: {
          a: { type: "string", default: "d", examples: ["e"] },
          b: { type: "string", examples: ["e"], enum: ["x"] },
        },
      }),
    ).toEqual({ a: "d", b: "e" });
  });
  it("returns {} for a missing or non-object schema", () => {
    expect(sampleEventPayload(undefined)).toEqual({});
    expect(sampleEventPayload({ type: "string" })).toEqual({});
  });
  it("caps recursion depth", () => {
    const deep: Record<string, unknown> = { type: "object", properties: {} };
    let cursor = deep;
    for (let i = 0; i < 6; i++) {
      const child: Record<string, unknown> = { type: "object", properties: {} };
      (cursor.properties as Record<string, unknown>).n = child;
      cursor = child;
    }
    expect(JSON.stringify(sampleEventPayload(deep)).length).toBeLessThan(80);
  });
});

describe("flattenSampleValues", () => {
  it("maps leaf paths under trigger.payload to display text", () => {
    const map = flattenSampleValues({
      title: "Hi",
      count: 2,
      system: { name: "api" },
      tags: ["a"],
      gone: null,
    });
    expect(map.get("trigger.payload.title")).toBe('"Hi"');
    expect(map.get("trigger.payload.count")).toBe("2");
    expect(map.get("trigger.payload.system.name")).toBe('"api"');
    expect(map.get("trigger.payload.tags")).toBe("[...]");
    expect(map.get("trigger.payload.gone")).toBe("null");
  });
  it("formats values", () => {
    expect(formatSampleValue(true)).toBe("true");
    expect(formatSampleValue({})).toBe("{...}");
  });
});

describe("evaluateFilterAgainstSample", () => {
  const payloadText = JSON.stringify({ severity: "critical", count: 5 });
  const base = { event: "incident.created", payloadText };

  it("is empty without an expression", () => {
    expect(evaluateFilterAgainstSample({ ...base, expression: undefined })).toEqual({ kind: "empty" });
    expect(evaluateFilterAgainstSample({ ...base, expression: "  " })).toEqual({ kind: "empty" });
  });
  it("matches and does not match", () => {
    expect(
      evaluateFilterAgainstSample({
        ...base,
        expression: 'trigger.payload.severity == "critical"',
      }).kind,
    ).toBe("match");
    expect(
      evaluateFilterAgainstSample({
        ...base,
        expression: 'trigger.payload.severity == "minor"',
      }).kind,
    ).toBe("no-match");
    expect(
      evaluateFilterAgainstSample({ ...base, expression: "trigger.payload.count > 3" }).kind,
    ).toBe("match");
  });
  it("exposes trigger.event", () => {
    expect(
      evaluateFilterAgainstSample({
        ...base,
        expression: 'trigger.event == "incident.created"',
      }).kind,
    ).toBe("match");
  });
  it("reports invalid JSON without evaluating", () => {
    const r = evaluateFilterAgainstSample({
      event: "x",
      payloadText: "{nope",
      expression: "true",
    });
    expect(r.kind).toBe("bad-payload");
  });
  it("reports a syntax error instead of throwing", () => {
    const r = evaluateFilterAgainstSample({ ...base, expression: "trigger.payload.severity ==" });
    expect(r.kind).toBe("error");
    expect(describePreviewResult(r)).toContain("could not be evaluated");
  });
  it("describes outcomes", () => {
    expect(describePreviewResult({ kind: "match" })).toContain("would fire");
    expect(describePreviewResult({ kind: "no-match" })).toContain("would not fire");
    expect(describePreviewResult({ kind: "empty" })).toContain("every event");
  });
});

describe("filterSampleFor", () => {
  const runScope = {
    source: "run" as const,
    runId: "run-1",
    runAt: new Date("2026-12-01T10:00:00Z"),
    trigger: { event: "incident.created", payload: { severity: "high" } },
    artifacts: {},
  };

  it("uses the picked run's payload when it was fired by this trigger", () => {
    const sample = filterSampleFor({
      event: "incident.created",
      scope: runScope,
      schemaPayload: { severity: "low" },
    });
    expect(sample.payload).toEqual({ severity: "high" });
    expect(sample.label).toContain("From the run");
    expect(sample.key).toBe("run:run-1");
  });

  it("uses the schema example for another trigger's run", () => {
    const sample = filterSampleFor({
      event: "incident.resolved",
      scope: runScope,
      schemaPayload: { severity: "low" },
    });
    expect(sample.payload).toEqual({ severity: "low" });
    expect(sample.key).toBe("schema");
  });

  it("uses the schema example without a real run", () => {
    const sample = filterSampleFor({
      event: "incident.created",
      scope: { ...runScope, source: "sample" },
      schemaPayload: { severity: "low" },
    });
    expect(sample.payload).toEqual({ severity: "low" });
    expect(sample.label).toContain("not real data");
  });
});
