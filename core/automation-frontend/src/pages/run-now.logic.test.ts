import { describe, expect, it } from "bun:test";
import {
  initialRunNowPayload,
  parseRunNowPayload,
  samplePayloadFromSchema,
} from "./run-now.logic";

const schema = {
  type: "object",
  properties: {
    issueKey: { type: "string" },
    lifecycle: { type: "string", enum: ["opened", "updated", "closed"] },
    count: { type: "integer" },
    labels: { type: "array", items: { type: "string" } },
    previous: { anyOf: [{ type: "object", properties: { status: { type: "string" } }, required: ["status"] }, { type: "null" }] },
    optional: { type: "string" },
  },
  required: ["issueKey", "lifecycle", "count", "labels", "previous"],
};

describe("samplePayloadFromSchema", () => {
  it("fills required fields with typed placeholders", () => {
    expect(samplePayloadFromSchema(schema)).toEqual({
      issueKey: "",
      lifecycle: "opened",
      count: 0,
      labels: [],
      previous: { status: "" },
    });
  });
  it("returns {} for a non-object schema", () => {
    expect(samplePayloadFromSchema({ type: "string" })).toEqual({});
    expect(samplePayloadFromSchema(undefined)).toEqual({});
  });
});

describe("initialRunNowPayload", () => {
  it("prefers the trigger's most recent run payload", () => {
    const result = initialRunNowPayload({
      triggerId: "jira",
      recentRuns: [
        { triggerId: "other", triggerPayload: { a: 1 } },
        { triggerId: "jira", triggerPayload: { issueKey: "OPS-1" } },
        { triggerId: "jira", triggerPayload: { issueKey: "OPS-0" } },
      ],
      payloadSchema: schema,
    });
    expect(result).toEqual({ payload: { issueKey: "OPS-1" }, source: "last-run" });
  });
  it("falls back to a schema skeleton", () => {
    expect(initialRunNowPayload({ triggerId: "jira", recentRuns: [], payloadSchema: schema }).source).toBe("schema");
  });
});

describe("parseRunNowPayload", () => {
  it("accepts an object and an empty text", () => {
    expect(parseRunNowPayload('{"a":1}')).toEqual({ ok: true, payload: { a: 1 } });
    expect(parseRunNowPayload("  ")).toEqual({ ok: true, payload: {} });
  });
  it("rejects invalid JSON and non-objects", () => {
    expect(parseRunNowPayload("{").ok).toBe(false);
    expect(parseRunNowPayload("[1]")).toEqual({ ok: false, error: "The payload must be a JSON object ({ ... })." });
  });
});
