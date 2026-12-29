import { describe, expect, it } from "bun:test";
import type { RegisteredCollector } from "@checkstack/healthcheck-backend-api";
import { defineCollectorResult } from "@checkstack/common";
import { healthResultJSONPath, healthResultNumber } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { CAPTURE_KEY, postProcessCollectorResult, runMessage } from "./collector-post-process";
import {
  CAPTURE_BODY_LIMIT_BYTES,
  MASKED_HEADER_VALUE,
  capUtf8,
  isSensitiveHeaderName,
  maskHeaders,
} from "./run-capture";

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
        statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
        body: { label: "Response body", symptom: "had an unexpected value", kind: "json" },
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
      secretValues: new Set(),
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
      secretValues: new Set(),
    });
    expect(processed.verdict).toBe("healthy");
    expect(processed.stored._collectorId).toBe("healthcheck-http.request");
    expect(processed.stored._assertions).toBeUndefined();
  });

  it("masks the run's secret values out of the capture, the stored fields and the failure message", () => {
    const secret = "tok-echoed-back-123456";
    const processed = postProcessCollectorResult({
      entry: {
        id: "e1",
        collectorId: "healthcheck-http.request",
        assertions: [
          { field: "body", jsonPath: "$.token", operator: "equals", value: "x", severity: "unhealthy" },
        ],
      },
      registered,
      // A secret straddling the 64 KiB cut is masked whole: masking runs first.
      result: {
        statusCode: 200,
        body: JSON.stringify({ pad: "a".repeat(CAPTURE_BODY_LIMIT_BYTES - 30), token: secret }),
      },
      secretValues: new Set([secret]),
    });
    expect(processed.verdict).toBe("unhealthy");
    expect(JSON.stringify(processed.stored)).not.toContain(secret);
    expect(JSON.stringify(processed.stored)).not.toContain(secret.slice(0, 12));
    expect(processed.failureMessage ?? "").not.toContain(secret);
    expect(JSON.stringify(processed.capture)).not.toContain(secret.slice(0, 12));
  });
});

describe("runMessage", () => {
  it("words the three verdicts", () => {
    expect(runMessage({ verdict: "healthy", latencyMs: 12 })).toBe("Completed in 12 ms");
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

  // Pattern rule, not a list: every vendor spelling of a credential header.
  it.each([
    ["Authorization", true],
    ["Proxy-Authorization", true],
    ["WWW-Authenticate", true],
    ["X-API-Key", true],
    ["api-key", true],
    ["apikey", true],
    ["X-ApiKey", true],
    ["x_api_key", true],
    ["x-goog-api-key", true],
    ["x-functions-key", true],
    ["Ocp-Apim-Subscription-Key", true],
    ["X-Amz-Security-Token", true],
    ["X-Auth-Token", true],
    ["x-access-token", true],
    ["X-CSRF-Token", true],
    ["X-XSRF-TOKEN", true],
    ["X-Client-Secret", true],
    ["X-Webhook-Secret", true],
    ["X-Hub-Signature-256", true],
    ["X-Slack-Signature", true],
    ["Cookie", true],
    ["Cookie2", true],
    ["Set-Cookie", true],
    ["Set-Cookie2", true],
    ["X-Session-Id", true],
    ["X-Credentials", true],
    ["X-Password", true],
    ["Content-Type", false],
    ["Content-Length", false],
    ["Cache-Control", false],
    ["X-Request-Id", false],
    ["ETag", false],
    ["Server", false],
    ["Date", false],
  ] as const)("%s masked: %p", (name, sensitive) => {
    expect(isSensitiveHeaderName(name)).toBe(sensitive);
    const { entries } = maskHeaders({ [name]: "value-1" });
    expect(entries[0]?.[1]).toBe(sensitive ? MASKED_HEADER_VALUE : "value-1");
  });
});

describe("config-derived rules (compileAssertions)", () => {
  const derivedSchema = z.object({
    success: healthResultNumber({
      "x-chart-type": "counter",
      "x-chart-label": "Success",
      "x-anomaly-enabled": false,
    }),
    raw: healthResultJSONPath({
      "x-chart-label": "Raw",
      "x-ephemeral": true,
      "x-uncaptured": true,
    }).optional(),
    shown: healthResultJSONPath({ "x-chart-label": "Shown", "x-ephemeral": true }).optional(),
  });
  const configSchema = z.object({ limit: z.number() });
  const derived = {
    qualifiedId: "demo.flow",
    collector: {
      config: { schema: configSchema },
      result: { schema: derivedSchema },
      resultContract: defineCollectorResult({
        schema: derivedSchema,
        assertable: { success: { label: "Success", symptom: "had an unexpected value", kind: "number" } },
      }),
      compileAssertions: ({
        config,
        result,
      }: {
        config: z.infer<typeof configSchema>;
        result: Record<string, unknown>;
      }) => [
        { id: "own", field: "success", operator: "lessThan", value: config.limit },
        ...(result.skipExtra === true
          ? []
          : [{ id: "extra", field: "success", operator: "greaterThan", value: 0 }]),
      ],
    },
  } as unknown as RegisteredCollector;

  it("grades the collector's own rules ahead of the stored ones", () => {
    const processed = postProcessCollectorResult({
      entry: {
        id: "e1",
        collectorId: "demo.flow",
        config: { limit: 3 },
        assertions: [{ id: "stored", field: "success", operator: "equals", value: 5 }],
      },
      registered: derived,
      result: { success: 5 },
      secretValues: new Set(),
    });
    const outcomes = processed.stored._assertions as Array<{ ruleId: string; passed: boolean }>;
    expect(outcomes.map((outcome) => outcome.ruleId)).toEqual(["own", "extra", "stored"]);
    expect(outcomes.map((outcome) => outcome.passed)).toEqual([false, true, true]);
    expect(processed.verdict).toBe("unhealthy");
  });

  it("a state the collector settled wins for its own rules, never for a written one", () => {
    const settling = {
      qualifiedId: "demo.flow",
      collector: {
        ...(derived as unknown as { collector: object }).collector,
        settledRuleStates: () => ({ own: "pass", stored: "pass" }),
      },
    } as unknown as RegisteredCollector;
    const grade = (assertions: unknown[]) =>
      postProcessCollectorResult({
        entry: { id: "e1", collectorId: "demo.flow", config: { limit: 3 }, assertions },
        registered: settling,
        result: { success: 5 },
        secretValues: new Set(),
      });
    expect(grade([]).verdict).toBe("healthy");
    expect(
      grade([{ id: "stored", field: "success", operator: "equals", value: 6 }]).verdict,
    ).toBe("unhealthy");
  });

  it("passes the raw result so a collector can drop rules for work that never ran", () => {
    const processed = postProcessCollectorResult({
      entry: { id: "e1", collectorId: "demo.flow", config: { limit: 9 } },
      registered: derived,
      result: { success: 1, skipExtra: true },
      secretValues: new Set(),
    });
    const outcomes = processed.stored._assertions as Array<{ ruleId: string }>;
    expect(outcomes.map((outcome) => outcome.ruleId)).toEqual(["own"]);
  });

  it("hands the collector the config exactly as stored (it reads old versions itself)", () => {
    let seen: unknown;
    const spying = {
      qualifiedId: "demo.flow",
      collector: {
        ...(derived as unknown as { collector: object }).collector,
        compileAssertions: ({ config }: { config: unknown }) => {
          seen = config;
          return [];
        },
      },
    } as unknown as RegisteredCollector;
    const stored = { limit: "stored-as-old-shape" };
    postProcessCollectorResult({
      entry: { id: "e1", collectorId: "demo.flow", config: stored },
      registered: spying,
      result: { success: 1 },
      secretValues: new Set(),
    });
    expect(seen).toBe(stored);
  });

  it("keeps an x-uncaptured field out of the capture and out of the stored result", () => {
    const processed = postProcessCollectorResult({
      entry: { id: "e1", collectorId: "demo.flow", config: { limit: 9 } },
      registered: derived,
      result: { success: 1, raw: '{"a":1}', shown: '{"b":2}' },
      secretValues: new Set(),
    });
    const fields = processed.capture?.sections.map((section) => section.field);
    expect(fields).toEqual(["shown"]);
    expect(processed.stored.raw).toBeUndefined();
  });
});
