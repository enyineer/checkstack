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

  it("names a field by its label and check item, keeping the path secondary", () => {
    // Regression: rows read "collectors / healthcheck-http / request · statusCode".
    const nested = {
      type: "object",
      properties: {
        collectors: {
          type: "object",
          properties: {
            "healthcheck-http.request": {
              type: "object",
              properties: {
                statusCode: { type: "integer", "x-chart-label": "HTTP status" },
                responseTimeMs: { type: "number", "x-chart-label": "Response time" },
                bodyLength: { type: "number" },
              },
            },
          },
        },
        connectionTimeMs: { type: "number", title: "Connect time" },
      },
    };
    const fields = anomalyFieldsFromResultSchema({
      schema: nested,
      collectors: {
        "healthcheck-http.request": { displayName: "HTTP request", fieldLabels: { statusCode: "Status code" } },
      },
    });
    expect(fields.map(({ path, label, source }) => ({ path, label, source }))).toEqual([
      // The item's declared label wins over the chart label.
      { path: "collectors.healthcheck-http.request.statusCode", label: "Status code", source: "HTTP request" },
      { path: "collectors.healthcheck-http.request.responseTimeMs", label: "Response time", source: "HTTP request" },
      // No label anywhere: the humanized key, never the raw camelCase key.
      { path: "collectors.healthcheck-http.request.bodyLength", label: "Body length", source: "HTTP request" },
      { path: "connectionTimeMs", label: "Connect time", source: undefined },
    ]);
  });

  it("ignores an invalid direction and a missing schema", () => {
    const bad = { properties: { x: { type: "number", "x-anomaly-direction": "sideways" } } };
    expect(anomalyFieldsFromResultSchema({ schema: bad })[0]?.defaultDirection).toBeUndefined();
    expect(anomalyFieldsFromResultSchema({ schema: undefined })).toEqual([]);
  });
});
