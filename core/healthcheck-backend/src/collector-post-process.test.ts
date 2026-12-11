import { describe, expect, it } from "bun:test";
import type { RegisteredCollector } from "@checkstack/backend-api";
import { defineCollectorResult } from "@checkstack/common";
import { healthResultJSONPath, healthResultNumber } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { CAPTURE_KEY, postProcessCollectorResult, runMessage } from "./collector-post-process";
import { CAPTURE_BODY_LIMIT_BYTES, MASKED_HEADER_VALUE, capUtf8, maskHeaders } from "./run-capture";

const resultSchema = z.object({
  statusCode: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Status",
    "x-anomaly-enabled": false,
  }),
  body: healthResultJSONPath({ "x-chart-label": "Body", "x-ephemeral": true }).optional(),
});

const registered = {
  qualifiedId: "healthcheck-http.request",
  collector: {
    result: { schema: resultSchema },
    resultContract: defineCollectorResult({
      schema: resultSchema,
      assertable: {
        statusCode: { label: "Status code", kind: "number" },
        body: { label: "Response body", kind: "json" },
      },
    }),
  },
} as unknown as RegisteredCollector;

describe("postProcessCollectorResult", () => {
  it("grades, captures the raw body, then strips it from the stored result", () => {
    const processed = postProcessCollectorResult({
      entry: {
        id: "e1",
        collectorId: "healthcheck-http.request",
        assertions: [
          { field: "body", jsonPath: "$.status", operator: "equals", value: "ok", severity: "degraded" },
        ],
      },
      registered,
      result: { statusCode: 200, body: JSON.stringify({ status: "slow" }) },
    });
    expect(processed.verdict).toBe("degraded");
    expect(processed.stored.body).toBeUndefined();
    expect(processed.stored.statusCode).toBe(200);
    expect(processed.capture?.sections[0]).toMatchObject({ kind: "body", field: "body" });
    expect(processed.stored[CAPTURE_KEY]).toEqual(processed.capture);
    expect(processed.stored._verdict).toMatchObject({ verdict: "degraded" });
  });

  it("is healthy with no rules and still annotates the collector id", () => {
    const processed = postProcessCollectorResult({
      entry: { id: "e1", collectorId: "healthcheck-http.request" },
      registered,
      result: { statusCode: 500 },
    });
    expect(processed.verdict).toBe("healthy");
    expect(processed.stored._collectorId).toBe("healthcheck-http.request");
    expect(processed.stored._assertions).toBeUndefined();
  });
});

describe("runMessage", () => {
  it("words the three verdicts", () => {
    expect(runMessage({ verdict: "healthy", latencyMs: 12 })).toBe("Completed in 12ms");
    expect(runMessage({ verdict: "degraded", errorMessage: "slow", latencyMs: 1 })).toBe("Degraded: slow");
    expect(runMessage({ verdict: "unhealthy", errorMessage: "down", latencyMs: 1 })).toBe("Check failed: down");
  });
});

describe("run capture", () => {
  it("caps at a UTF-8 boundary and keeps the real byte count", () => {
    const text = "é".repeat(CAPTURE_BODY_LIMIT_BYTES);
    const capped = capUtf8({ text, limit: CAPTURE_BODY_LIMIT_BYTES });
    expect(capped.byteLength).toBe(CAPTURE_BODY_LIMIT_BYTES * 2);
    expect(capped.truncatedAt).toBe(CAPTURE_BODY_LIMIT_BYTES);
    expect(capped.text).toBe("é".repeat(CAPTURE_BODY_LIMIT_BYTES / 2));
    expect(capUtf8({ text: "short", limit: 10 })).toEqual({ text: "short", byteLength: 5 });
  });

  it("masks sensitive headers", () => {
    const { entries, masked } = maskHeaders({
      "Content-Type": "application/json",
      Authorization: "Bearer abc",
      "Set-Cookie": ["a=1", "b=2"],
      "X-Session-Id": "s",
    });
    expect(entries).toEqual([
      ["Content-Type", "application/json"],
      ["Authorization", MASKED_HEADER_VALUE],
      ["Set-Cookie", MASKED_HEADER_VALUE],
      ["X-Session-Id", MASKED_HEADER_VALUE],
    ]);
    expect(masked).toEqual(["authorization", "set-cookie", "x-session-id"]);
  });
});
