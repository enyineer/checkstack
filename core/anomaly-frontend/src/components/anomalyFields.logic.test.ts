import { describe, expect, it } from "bun:test";
import { anomalyFieldsFromResultSchema } from "./anomalyFields.logic";

describe("anomalyFieldsFromResultSchema", () => {
  const schema = {
    type: "object",
    properties: {
      statusCode: { type: "integer" },
      responseTimeMs: { type: ["number", "null"], "x-chart-unit": "ms", "x-anomaly-direction": "lower-is-better" },
      ok: { type: "boolean" },
      body: { type: "string" },
      traceId: { type: "string" },
      error: { type: "number" },
      tls: { type: "object", properties: { daysRemaining: { type: "number" }, issuer: { type: "string" } } },
    },
  };

  it("offers only numeric and boolean fields (no body, trace id or error)", () => {
    expect(anomalyFieldsFromResultSchema({ schema }).map((f) => f.path)).toEqual([
      "statusCode",
      "responseTimeMs",
      "ok",
      "tls.daysRemaining",
    ]);
  });

  it("reads the nullable type and the declared defaults", () => {
    const field = anomalyFieldsFromResultSchema({ schema }).find((f) => f.path === "responseTimeMs");
    expect(field).toMatchObject({ type: "number", unit: "ms", defaultDirection: "lower-is-better", defaultEnabled: true });
  });

  it("ignores an invalid direction and a missing schema", () => {
    const bad = { properties: { x: { type: "number", "x-anomaly-direction": "sideways" } } };
    expect(anomalyFieldsFromResultSchema({ schema: bad })[0]?.defaultDirection).toBeUndefined();
    expect(anomalyFieldsFromResultSchema({ schema: undefined })).toEqual([]);
  });
});
