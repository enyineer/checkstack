import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { Versioned, defineCollectorResult } from "@checkstack/common";
import {
  computeAssertionKey,
  healthResultNumber,
  healthResultString,
  type CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import { createMaskingContext } from "@checkstack/secrets-backend";
import { HealthCheckService } from "./service";
import { gradeSatelliteResult } from "./satellite-grading";

/**
 * Satellite ingest evaluates assertions ON THE CORE (satellites never held
 * the assertion semantics — before this, satellite-executed checks silently
 * skipped assertions), then strips ephemeral fields for parity with local
 * runs. `processSatelliteResult` returns the processed status + result record
 * (and the check name); the shared post-run path persists it. These tests
 * assert on that returned payload.
 */

const KEY = computeAssertionKey({
  assertion: { field: "statusCode", operator: "equals", value: 200 },
});

// `body` is ephemeral: assertable at evaluation time, never persisted.
const collectorResultSchema = z.object({
  statusCode: healthResultNumber({
    "x-chart-type": "counter",
    "x-anomaly-enabled": false,
  }),
  body: healthResultString({ "x-ephemeral": true }),
});

function buildService({ entries }: { entries: CollectorConfigEntry[] }) {
  const db = {
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() =>
          Promise.resolve([
            {
              name: "Test check",
              strategyId: "test-strategy",
              config: {},
              collectors: entries,
            },
          ]),
        ),
      })),
    })),
  };

  const collectorRegistry = {
    register: mock(() => {}),
    getCollector: mock(() => ({
      collector: {
        id: "test-collector",
        config: new Versioned({
          version: 1,
          schema: z.object({
            secretEnv: z.record(z.string(), z.string()).optional(),
          }),
        }),
        result: new Versioned({ version: 1, schema: collectorResultSchema }),
        resultContract: defineCollectorResult({
          schema: collectorResultSchema,
          assertable: {
            statusCode: { label: "statusCode", symptom: "had an unexpected value", kind: "number" },
            body: { label: "body", symptom: "had an unexpected value", kind: "string" },
          },
        }),
      },
    })),
    getCollectors: mock(() => []),
  };

  return new HealthCheckService(
    db as unknown as ConstructorParameters<typeof HealthCheckService>[0],
    { getStrategy: () => undefined } as unknown as ConstructorParameters<
      typeof HealthCheckService
    >[1],
    collectorRegistry as unknown as ConstructorParameters<
      typeof HealthCheckService
    >[2],
  );
}

function satelliteResult({ statusCode }: { statusCode: number }) {
  return {
    status: "healthy",
    latencyMs: 42,
    message: "Completed in 42ms",
    metadata: {
      collectors: {
        "entry-1": {
          _collectorId: "test-collector",
          statusCode,
          body: '{"status":"ok"}',
        },
      },
    },
  };
}

const entries: CollectorConfigEntry[] = [
  {
    id: "entry-1",
    collectorId: "test-collector",
    config: {},
    assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
  },
];

/** For a check that exists and is not paused. */
async function ingest(
  service: HealthCheckService,
  input: Parameters<HealthCheckService["processSatelliteResult"]>[0],
) {
  const processed = await service.processSatelliteResult(input);
  if (!processed) throw new Error("expected the result to be accepted");
  return processed;
}

async function process({
  entries,
  statusCode,
}: {
  entries: CollectorConfigEntry[];
  statusCode: number;
}) {
  const service = buildService({ entries });
  return ingest(service, {
    configId: "config-1",
    status: "healthy",
    result: satelliteResult({ statusCode }) as never,
    secretDeps: undefined,
  });
}

function collectorEntryOf(resultRecord: Record<string, unknown>) {
  const result = resultRecord as {
    metadata: { collectors: Record<string, Record<string, unknown>> };
  };
  return result.metadata.collectors["entry-1"];
}

describe("processSatelliteResult - assertion evaluation at ingest", () => {
  it("downgrades a satellite-healthy run whose assertion fails", async () => {
    const { status, resultRecord } = await process({ entries, statusCode: 404 });
    expect(status).toBe("unhealthy");

    const entry = collectorEntryOf(resultRecord);
    expect(entry._assertionFailed).toBe("statusCode should be 200, but was 404");
    expect(entry._assertions).toEqual([
      expect.objectContaining({ key: KEY, passed: false, actual: "404" }),
    ]);
    expect((resultRecord as { message: string }).message).toBe(
      "Check failed: statusCode should be 200, but was 404",
    );
  });

  it("keeps a passing run healthy and stores the passing outcome", async () => {
    const { status, resultRecord } = await process({ entries, statusCode: 200 });
    expect(status).toBe("healthy");

    const entry = collectorEntryOf(resultRecord);
    expect(entry._assertionFailed).toBeUndefined();
    expect(entry._assertions).toEqual([
      expect.objectContaining({ key: KEY, passed: true, actual: "200" }),
    ]);
  });

  it("resolves the check name for the notification", async () => {
    const { configName } = await process({ entries, statusCode: 200 });
    expect(configName).toBe("Test check");
  });

  it("strips ephemeral fields AFTER assertions ran against them", async () => {
    const withBodyAssertion: CollectorConfigEntry[] = [
      {
        id: "entry-1",
        collectorId: "test-collector",
        config: {},
        assertions: [
          {
            field: "body.$",
            jsonPath: "$.status",
            operator: "equals",
            value: "ok",
          },
        ],
      },
    ];
    const { status, resultRecord } = await process({
      entries: withBodyAssertion,
      statusCode: 200,
    });

    const entry = collectorEntryOf(resultRecord);
    // The JSONPath assertion evaluated against the (ephemeral) body...
    expect(entry._assertions).toEqual([
      expect.objectContaining({ passed: true, actual: '"ok"' }),
    ]);
    // ...but the body itself never reaches storage.
    expect(entry.body).toBeUndefined();
    expect(entry.statusCode).toBe(200);
    expect(status).toBe("healthy");
  });

  it("tolerates collector entries the config no longer knows", async () => {
    const { status, resultRecord } = await process({
      entries: [],
      statusCode: 500,
    });
    // No assertions configured: status passes through untouched.
    expect(status).toBe("healthy");
    const entry = collectorEntryOf(resultRecord);
    expect(entry._assertions).toBeUndefined();
  });
});

describe("processSatelliteResult - secret masking (parity with local runs)", () => {
  const SECRET = "sk-live-satellite-9f8e7d6c5b4a";

  it("masks a secret the target echoed back out of the capture and the stored result", async () => {
    const withSecretEnv: CollectorConfigEntry[] = [
      {
        id: "entry-1",
        collectorId: "test-collector",
        config: { secretEnv: { API_TOKEN: "${{ secrets.api_token }}" } },
        assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
      },
    ];
    const service = buildService({ entries: withSecretEnv });
    const resolveForRun = mock(
      async ({ secretEnv }: { secretEnv: Record<string, string> }) => ({
        env: Object.fromEntries(
          Object.keys(secretEnv).map((key) => [key, SECRET]),
        ),
        masking: createMaskingContext({ values: [SECRET] }),
      }),
    );
    const { resultRecord } = await ingest(service, {
      configId: "config-1",
      status: "healthy",
      result: {
        status: "healthy",
        latencyMs: 5,
        message: `Completed, echoed ${SECRET}`,
        metadata: {
          collectors: {
            "entry-1": {
              _collectorId: "test-collector",
              statusCode: 200,
              // httpbin-style `/anything`: the request header comes back.
              body: JSON.stringify({ headers: { Authorization: `Bearer ${SECRET}` } }),
            },
          },
        },
      } as never,
      secretDeps: {
        internalSecrets: {} as never,
        secretResolver: { resolveForRun },
      },
    });

    expect(resolveForRun).toHaveBeenCalledTimes(1);
    const serialized = JSON.stringify(resultRecord);
    expect(serialized).not.toContain(SECRET);
    const entry = collectorEntryOf(resultRecord);
    const capture = entry._capture as {
      sections: Array<{ kind: string; text?: string }>;
    };
    const body = capture.sections.find((section) => section.kind === "body");
    expect(body?.text).toContain("Bearer ");
    expect(body?.text).not.toContain(SECRET);
  });

  it("still counts a run while a secret of the check cannot be read, without its details", async () => {
    const service = buildService({
      entries: [
        {
          ...entries[0],
          config: { secretEnv: { API_TOKEN: "${{ secrets.deleted }}" } },
        },
      ],
    });
    const processed = await ingest(service, {
      configId: "config-1",
      status: "healthy",
      result: {
        ...satelliteResult({ statusCode: 500 }),
        message: `Echoed ${SECRET}`,
      } as never,
      secretDeps: {
        internalSecrets: {} as never,
        secretResolver: {
          resolveForRun: async () => {
            throw new Error("Secret not found: deleted");
          },
        },
      },
    });
    // The rule was graded: the outage is not lost.
    expect(processed.status).toBe("unhealthy");
    expect(processed.resultRecord).toEqual({
      status: "unhealthy",
      latencyMs: 42,
      message:
        "The details of this run were not stored because a secret of the check could not be read.",
      metadata: {},
    });
  });
});

describe("processSatelliteResult - an item whose probe could not complete", () => {
  it("stores the failure without the raw fields of the partial result", async () => {
    const service = buildService({ entries });
    const { status, resultRecord } = await ingest(service, {
      configId: "config-1",
      status: "unhealthy",
      result: {
        status: "unhealthy",
        latencyMs: 5,
        metadata: {
          collectors: {
            "entry-1": {
              _collectorId: "test-collector",
              _collectorError: "Connection reset",
              statusCode: 200,
              body: "raw response",
            },
          },
        },
      } as never,
      secretDeps: undefined,
    });
    expect(status).toBe("unhealthy");
    const item = collectorEntryOf(resultRecord);
    expect(item).toMatchObject({
      _collectorId: "test-collector",
      _collectorError: "Connection reset",
      statusCode: 200,
    });
    expect(item._transport).toBeDefined();
    expect(JSON.stringify(resultRecord)).not.toContain("raw response");
  });

  it("stores nothing of the partial result when the check type is unknown", () => {
    const { resultRecord } = gradeSatelliteResult({
      status: "unhealthy",
      result: {
        status: "unhealthy",
        latencyMs: 5,
        metadata: {
          connected: true,
          collectors: {
            "entry-1": { _collectorError: "Connection reset", body: "raw response" },
          },
        },
      } as never,
      entries,
      collectorRegistry: { getCollector: () => undefined } as never,
      secretValues: new Set(),
    });
    expect(JSON.stringify(resultRecord)).not.toContain("raw response");
    expect(collectorEntryOf(resultRecord)._collectorError).toBe("Connection reset");
  });
});
