import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { PingHealthCheckStrategy as StrategyPingHealthCheckStrategy } from "./strategy";
import { PingCollector as PingPingCollector } from "./ping-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyPingHealthCheckStrategy().config.schema,
  ping: new PingPingCollector().config.schema,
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

describe("ping config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("ping: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "ping",
      base: { host: "h" },
      patch: { host: "x".repeat(254) },
    });
  });

  test("ping: rejects more than 10 packets", () => {
    expectRejected({
      role: "ping",
      base: { host: "h" },
      patch: { count: 11 },
    });
  });

  test("ping: rejects a timeout above ten minutes", () => {
    expectRejected({
      role: "ping",
      base: { host: "h" },
      patch: { timeout: 600_001 },
    });
  });
});
