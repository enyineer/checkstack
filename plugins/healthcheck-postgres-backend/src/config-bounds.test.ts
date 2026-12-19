import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { PostgresHealthCheckStrategy as StrategyPostgresHealthCheckStrategy } from "./strategy";
import { QueryCollector as QueryQueryCollector } from "./query-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyPostgresHealthCheckStrategy().config.schema,
  query: new QueryQueryCollector().config.schema,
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

describe("PostgreSQL config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", database: "d", user: "u", password: "p" },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a user above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", database: "d", user: "u", password: "p" },
      patch: { user: "x".repeat(256) },
    });
  });

  test("strategy: rejects a password above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", database: "d", user: "u", password: "p" },
      patch: { password: "x".repeat(1025) },
    });
  });

  test("strategy: rejects a CA bundle above 65536 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", database: "d", user: "u", password: "p" },
      patch: { sslCa: "x".repeat(65537) },
    });
  });

  test("query: rejects a query above 10000 characters", () => {
    expectRejected({
      role: "query",
      base: { query: "SELECT 1" },
      patch: { query: "x".repeat(10001) },
    });
  });
});
