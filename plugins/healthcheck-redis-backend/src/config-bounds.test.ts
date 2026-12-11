import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import { RedisHealthCheckStrategy as StrategyRedisHealthCheckStrategy } from "./strategy";
import { CommandCollector as CommandCommandCollector } from "./command-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyRedisHealthCheckStrategy().config.schema,
  command: new CommandCommandCollector().config.schema,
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

describe("Redis config bounds", () => {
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

  test("strategy: rejects a password above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { password: "x".repeat(1025) },
    });
  });

  test("strategy: rejects a database number above 255", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { database: 256 },
    });
  });

  test("command: rejects an argument above 8192 characters", () => {
    expectRejected({
      role: "command",
      base: {},
      patch: { args: "x".repeat(8193) },
    });
  });
});

/**
 * The labelled enums the editor renders and the dry run (`validateConfiguration`)
 * checks: a value outside the enum is rejected, and every value has a label.
 */
describe("labelled enums", () => {
  test("command: command rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "command", base: {}, patch: { command: "FLUSHALL" } });
    const schema = schemas["command"];
    if (!schema) throw new Error("unknown role command");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["command"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
});
