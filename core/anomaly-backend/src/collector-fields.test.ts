import { describe, expect, test } from "bun:test";
import { instancesByType, readCollectorFields } from "./collector-fields";

describe("readCollectorFields", () => {
  test("keeps every item of one type apart and skips what cannot be learned", () => {
    const items = readCollectorFields({
      a: { _collectorId: "http.request", _assertions: [], latencyMs: 5, ok: true, body: { x: 1 } },
      b: { _collectorId: "http.request", latencyMs: 900 },
      noType: { latencyMs: 1 },
      broken: "text",
    });
    expect(items).toEqual([
      {
        instanceId: "a",
        collectorId: "http.request",
        values: [
          { fieldName: "latencyMs", value: 5 },
          { fieldName: "ok", value: true },
        ],
      },
      { instanceId: "b", collectorId: "http.request", values: [{ fieldName: "latencyMs", value: 900 }] },
    ]);
    expect(instancesByType(items)).toEqual(new Map([["http.request", new Set(["a", "b"])]]));
  });
});
