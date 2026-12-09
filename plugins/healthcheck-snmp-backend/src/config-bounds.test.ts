import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { SnmpHealthCheckStrategy as StrategySnmpHealthCheckStrategy } from "./strategy";
import { SnmpCollector as SnmpSnmpCollector } from "./snmp-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategySnmpHealthCheckStrategy().config.schema,
  snmp: new SnmpSnmpCollector().config.schema,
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

describe("SNMP config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a community string above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { community: "x".repeat(1025) },
    });
  });

  test("strategy: rejects a v3 user above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { v3Username: "x".repeat(256) },
    });
  });

  test("snmp: rejects an OID above 1024 characters", () => {
    expectRejected({
      role: "snmp",
      base: { oid: "1.3.6.1.2.1.1.3.0" },
      patch: { oid: "x".repeat(1025) },
    });
  });
});
