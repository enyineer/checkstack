import { describe, expect, mock, test } from "bun:test";
import { z } from "zod";
import type {
  CollectorRunContext,
  HealthCheckStrategy,
  RegisteredCollector,
} from "@checkstack/healthcheck-backend-api";
import {
  runHealthCheckCollection,
  worseCollectionVerdict,
  type CollectionVerdict,
  type CollectorOutcome,
} from "./health-check-collection";

/**
 * The run verdict is the WORST collector verdict: a run whose only failures
 * are `degraded` rules is degraded, never collapsed into unhealthy; a
 * transport failure (abort) is unhealthy.
 */

const runContext: CollectorRunContext = {
  check: { id: "cfg-1", name: "API", intervalSeconds: 60 },
  system: { id: "sys-1", name: "API", metadata: {} },
};

const logger = { debug: mock(), info: mock(), warn: mock(), error: mock() } as never;

function strategy({ fail = false }: { fail?: boolean } = {}): HealthCheckStrategy {
  return {
    id: "http",
    config: { schema: z.object({}) },
    createClient: mock(async () => {
      if (fail) throw new Error("connect ECONNREFUSED");
      return { client: {}, close: async () => {} };
    }),
  } as unknown as HealthCheckStrategy;
}

const registered = {
  qualifiedId: "http.probe",
  ownerPlugin: { pluginId: "http" },
  collector: {
    id: "probe",
    config: { schema: z.object({}) },
    result: { schema: z.object({}) },
    execute: mock(async () => ({ result: { ok: true } })),
  },
} as unknown as RegisteredCollector;

/** Each entry declares the verdict its (graded) result maps to. */
async function runWith(verdicts: CollectionVerdict[], { fail = false } = {}) {
  return runHealthCheckCollection<{ collectorId: string; id: string; verdict: CollectionVerdict }>({
    strategy: strategy({ fail }),
    strategyConfig: {},
    collectors: verdicts.map((verdict, index) => ({ collectorId: "http.probe", id: `c${index}`, verdict })),
    runContext,
    pluginId: "http",
    logger,
    hooks: {
      getCollector: () => registered,
      prepareCollectorConfig: async () => ({}),
      mapResult: ({ entry }): CollectorOutcome => ({
        storageKey: entry.id,
        success: entry.verdict === "healthy",
        verdict: entry.verdict,
        ...(entry.verdict === "healthy" ? {} : { error: `${entry.verdict} rule failed` }),
        storedResult: {},
      }),
      mapError: ({ entry }): CollectorOutcome => ({
        storageKey: entry.id,
        success: false,
        storedResult: {},
      }),
    },
  });
}

describe("collection verdict", () => {
  test("worst wins: unhealthy > degraded > healthy", () => {
    expect(worseCollectionVerdict("healthy", "degraded")).toBe("degraded");
    expect(worseCollectionVerdict("degraded", "healthy")).toBe("degraded");
    expect(worseCollectionVerdict("degraded", "unhealthy")).toBe("unhealthy");
    expect(worseCollectionVerdict("unhealthy", "degraded")).toBe("unhealthy");
  });

  test("a run whose only failures are degraded rules is degraded", async () => {
    const outcome = await runWith(["healthy", "degraded", "degraded"]);
    expect(outcome.verdict).toBe("degraded");
    expect(outcome.aborted).toBe(false);
  });

  test("one unhealthy collector makes the run unhealthy", async () => {
    expect((await runWith(["degraded", "unhealthy"])).verdict).toBe("unhealthy");
  });

  test("all healthy is healthy", async () => {
    expect((await runWith(["healthy", "healthy"])).verdict).toBe("healthy");
  });

  test("a transport failure aborts as unhealthy with the error kept for its stage", async () => {
    const outcome = await runWith(["degraded"], { fail: true });
    expect(outcome.aborted).toBe(true);
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.abortError).toBeInstanceOf(Error);
  });
});
