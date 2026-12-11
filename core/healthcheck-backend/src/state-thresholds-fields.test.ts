import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  ConsecutiveThresholdsSchema,
  WindowThresholdsSchema,
  DEFAULT_STATE_THRESHOLDS,
  healthCheckRecoveryMs,
  type HealthCheckStatus,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { evaluateHealthStatus } from "./state-evaluator";

/**
 * Guard for the bug class "a stored setting that does nothing"
 * (`healthy.minSuccessCount` was stored, shown and never changed an outcome).
 *
 * Every numeric field of every threshold mode is enumerated FROM THE SCHEMA,
 * so a field added later is covered automatically: for each one there must be
 * a run history where changing ONLY that field changes the evaluated status.
 */

type Path = readonly string[];

function unwrap(schema: z.ZodType): z.ZodType {
  let current: z.ZodType = schema;
  while (current instanceof z.ZodDefault || current instanceof z.ZodOptional) {
    current = current.unwrap() as z.ZodType;
  }
  return current;
}

function numericLeafPaths({ schema, prefix = [] }: { schema: z.ZodType; prefix?: Path }): Path[] {
  const inner = unwrap(schema);
  if (inner instanceof z.ZodNumber) return [prefix];
  if (inner instanceof z.ZodObject) {
    return Object.entries(inner.shape as Record<string, z.ZodType>).flatMap(([key, child]) =>
      numericLeafPaths({ schema: child, prefix: [...prefix, key] }),
    );
  }
  return [];
}

function getAt({ value, path }: { value: unknown; path: Path }): number {
  let current: unknown = value;
  for (const key of path) current = (current as Record<string, unknown>)[key];
  return current as number;
}

function setAt<T>({ value, path, next }: { value: T; path: Path; next: number }): T {
  const copy = structuredClone(value) as Record<string, unknown>;
  let current = copy;
  for (const key of path.slice(0, -1)) current = current[key] as Record<string, unknown>;
  current[path.at(-1)!] = next;
  return copy as T;
}

/** Every run history up to `maxLength` runs (newest first). */
function* histories({ maxLength }: { maxLength: number }): Generator<HealthCheckStatus[]> {
  for (let length = 1; length <= maxLength; length++) {
    for (let mask = 0; mask < 2 ** length; mask++) {
      yield Array.from({ length }, (_, i) => ((mask >> i) & 1 ? "unhealthy" : "healthy"));
    }
  }
}

function evaluate({ statuses, thresholds }: { statuses: HealthCheckStatus[]; thresholds: StateThresholds }) {
  const now = Date.now();
  return evaluateHealthStatus({
    runs: statuses.map((status, i) => ({ status, timestamp: new Date(now - i * 60_000) })),
    thresholds,
  });
}

function fieldMatters({ base, path }: { base: StateThresholds; path: Path }): boolean {
  const current = getAt({ value: base, path });
  for (const delta of [1, 2, 3, -1]) {
    const next = current + delta;
    if (next < 1) continue;
    const changed = setAt({ value: base, path, next });
    for (const statuses of histories({ maxLength: 10 })) {
      if (evaluate({ statuses, thresholds: base }) !== evaluate({ statuses, thresholds: changed })) {
        return true;
      }
    }
  }
  return false;
}

const BASES: Array<{ mode: string; schema: z.ZodType; base: StateThresholds }> = [
  { mode: "consecutive", schema: ConsecutiveThresholdsSchema, base: DEFAULT_STATE_THRESHOLDS },
  {
    mode: "window",
    schema: WindowThresholdsSchema,
    base: { mode: "window", windowSize: 5, degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 4 } },
  },
];

describe("every stored threshold field changes the evaluated status", () => {
  for (const { mode, schema, base } of BASES) {
    const paths = numericLeafPaths({ schema });
    test(`${mode}: the schema has numeric fields to check`, () => {
      expect(paths.length).toBeGreaterThan(0);
    });
    for (const path of paths) {
      test(`${mode}: ${path.join(".")}`, () => {
        expect(fieldMatters({ base, path })).toBe(true);
      });
    }
  }

  test("consecutive mode no longer carries the dead healthy.minSuccessCount", () => {
    expect(Object.keys(ConsecutiveThresholdsSchema.shape)).not.toContain("healthy");
  });
});

describe("recovery time changes when a problem closes", () => {
  test("a custom recovery time is used as is", () => {
    expect(healthCheckRecoveryMs({ recoverySeconds: 600, intervalSeconds: 60 })).toBe(600_000);
    expect(healthCheckRecoveryMs({ recoverySeconds: 120, intervalSeconds: 60 })).not.toBe(
      healthCheckRecoveryMs({ recoverySeconds: 600, intervalSeconds: 60 }),
    );
  });

  test("Automatic is about two runs, bounded 2 to 30 minutes", () => {
    expect(healthCheckRecoveryMs({ recoverySeconds: null, intervalSeconds: 10 })).toBe(2 * 60_000);
    expect(healthCheckRecoveryMs({ recoverySeconds: null, intervalSeconds: 300 })).toBe(10 * 60_000);
    expect(healthCheckRecoveryMs({ recoverySeconds: null, intervalSeconds: 86_400 })).toBe(30 * 60_000);
  });
});
