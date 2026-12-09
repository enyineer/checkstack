import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { ContainerHealthCheckStrategy as StrategyContainerHealthCheckStrategy } from "./strategy";
import { ContainerStatusCollector as StatusContainerStatusCollector } from "./collectors/status-collector";
import { ContainerStatsCollector as StatsContainerStatsCollector } from "./collectors/stats-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyContainerHealthCheckStrategy().config.schema,
  status: new StatusContainerStatusCollector().config.schema,
  stats: new StatsContainerStatsCollector().config.schema,
};

/** `patch` must be rejected on top of a `base` that is itself valid. */
function expectRejected({
  role,
  base,
  patch,
}: {
  role: string;
  base: Record<string, unknown>;
  patch: Record<string, unknown>;
}): void {
  const schema = schemas[role];
  if (!schema) throw new Error(`unknown role ${role}`);
  expect(schema.safeParse(base).success).toBe(true);
  expect(schema.safeParse({ ...base, ...patch }).success).toBe(false);
}

describe("container config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects an endpoint longer than 2048 characters", () => {
    expectRejected({
      role: "strategy",
      base: { container: "c" },
      patch: { endpoint: "x".repeat(2049) },
    });
  });

  test("strategy: rejects a container name above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { container: "c" },
      patch: { container: "x".repeat(256) },
    });
  });
});
