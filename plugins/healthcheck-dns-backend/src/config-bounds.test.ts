import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import { DnsHealthCheckStrategy as StrategyDnsHealthCheckStrategy } from "./strategy";
import { LookupCollector as LookupLookupCollector } from "./lookup-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyDnsHealthCheckStrategy().config.schema,
  lookup: new LookupLookupCollector().config.schema,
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

describe("DNS config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a nameserver longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: {},
      patch: { nameserver: "x".repeat(254) },
    });
  });

  test("lookup: rejects a hostname longer than a DNS name", () => {
    expectRejected({
      role: "lookup",
      base: { hostname: "example.com" },
      patch: { hostname: "x".repeat(254) },
    });
  });

  test("lookup: rejects a nameserver longer than a DNS name", () => {
    expectRejected({
      role: "lookup",
      base: { hostname: "example.com" },
      patch: { nameserver: "x".repeat(254) },
    });
  });
});

/**
 * The labelled enums the editor renders and the dry run (`validateConfiguration`)
 * checks: a value outside the enum is rejected, and every value has a label.
 */
describe("labelled enums", () => {
  test("lookup: recordType rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "lookup", base: { hostname: "example.com" }, patch: { recordType: "DNSKEY" } });
    const schema = schemas["lookup"];
    if (!schema) throw new Error("unknown role lookup");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["recordType"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
});
