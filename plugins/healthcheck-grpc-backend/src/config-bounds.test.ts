import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { GrpcHealthCheckStrategy as StrategyGrpcHealthCheckStrategy } from "./strategy";
import { HealthCollector as HealthHealthCollector } from "./health-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyGrpcHealthCheckStrategy().config.schema,
  health: new HealthHealthCollector().config.schema,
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

describe("gRPC config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", port: 50051 },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a service name above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", port: 50051 },
      patch: { service: "x".repeat(256) },
    });
  });

  test("health: rejects a service name above 255 characters", () => {
    expectRejected({
      role: "health",
      base: {},
      patch: { service: "x".repeat(256) },
    });
  });
});
