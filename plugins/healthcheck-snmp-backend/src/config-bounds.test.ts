import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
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

/**
 * The labelled enums the editor renders and the dry run (`validateConfiguration`)
 * checks: a value outside the enum is rejected, and every value has a label.
 */
describe("labelled enums", () => {
  test("strategy: version rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "strategy", base: { host: "h" }, patch: { version: "2" } });
    const schema = schemas["strategy"];
    if (!schema) throw new Error("unknown role strategy");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["version"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
  test("strategy: v3SecurityLevel rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "strategy", base: { host: "h" }, patch: { v3SecurityLevel: "none" } });
    const schema = schemas["strategy"];
    if (!schema) throw new Error("unknown role strategy");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["v3SecurityLevel"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
  test("strategy: v3AuthProtocol rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "strategy", base: { host: "h" }, patch: { v3AuthProtocol: "sha1" } });
    const schema = schemas["strategy"];
    if (!schema) throw new Error("unknown role strategy");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["v3AuthProtocol"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
  test("strategy: v3PrivProtocol rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "strategy", base: { host: "h" }, patch: { v3PrivProtocol: "aes128" } });
    const schema = schemas["strategy"];
    if (!schema) throw new Error("unknown role strategy");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["v3PrivProtocol"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
});
