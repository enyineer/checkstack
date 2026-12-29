import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { healthCheckContract, MAX_BULK_SYSTEM_IDS } from "./rpc-contract";
import { CreateHealthCheckConfigurationSchema } from "./schemas";
import { GetBulkSystemHeartbeatInputSchema } from "./heartbeat";

/**
 * 1.0 API sweep: every list/bulk input has a default AND a maximum, and the id
 * field names agree across procedures.
 */
function inputSchemaFor(procName: keyof typeof healthCheckContract): ZodType {
  const proc = healthCheckContract[procName] as unknown as Record<
    string,
    unknown
  >;
  const orpc = proc["~orpc"] as { inputSchema?: ZodType };
  if (!orpc.inputSchema) throw new Error(`${String(procName)} has no input`);
  return orpc.inputSchema;
}

describe("healthcheck history inputs are bounded", () => {
  for (const name of ["getHistory", "getDetailedHistory"] as const) {
    test(`${name} defaults limit/offset and caps limit at 100`, () => {
      const schema = inputSchemaFor(name);
      const parsed = schema.parse({ sortOrder: "desc" }) as {
        limit: number;
        offset: number;
      };
      expect(parsed.limit).toBe(10);
      expect(parsed.offset).toBe(0);
      expect(schema.safeParse({ sortOrder: "desc", limit: 100 }).success).toBe(
        true,
      );
      expect(schema.safeParse({ sortOrder: "desc", limit: 101 }).success).toBe(
        false,
      );
      expect(schema.safeParse({ sortOrder: "desc", limit: 0 }).success).toBe(
        false,
      );
      expect(schema.safeParse({ sortOrder: "desc", limit: 1.5 }).success).toBe(
        false,
      );
      expect(schema.safeParse({ sortOrder: "desc", offset: -1 }).success).toBe(
        false,
      );
    });
  }

  test("getRunsForAnalysis caps limitPerAssignment", () => {
    const schema = inputSchemaFor("getRunsForAnalysis");
    const startDate = new Date();
    expect(schema.safeParse({ startDate }).success).toBe(true);
    expect(
      schema.safeParse({ startDate, limitPerAssignment: 1000 }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ startDate, limitPerAssignment: 1001 }).success,
    ).toBe(false);
    // A caller that names neither a sample nor periods gets what it always got.
    expect(schema.parse({ startDate })).toMatchObject({ sample: "latest", periods: [] });
  });
});

describe("healthcheck bulk reads cap the system id list", () => {
  const tooMany = Array.from(
    { length: MAX_BULK_SYSTEM_IDS + 1 },
    (_, index) => `s${index}`,
  );
  const ok = tooMany.slice(0, MAX_BULK_SYSTEM_IDS);

  test("getBulkSystemHealthStatus, getBulkSystemHealthMatrix, getBulkAssignedHealthCheckCounts", () => {
    for (const name of [
      "getBulkSystemHealthStatus",
      "getBulkSystemHealthMatrix",
      "getBulkAssignedHealthCheckCounts",
      "getBulkHealthState",
    ] as const) {
      const schema = inputSchemaFor(name);
      expect(schema.safeParse({ systemIds: ok }).success).toBe(true);
      expect(schema.safeParse({ systemIds: tooMany }).success).toBe(false);
    }
  });

  test("getBulkRunStats caps systemIds and requires an integer maxBuckets", () => {
    const schema = inputSchemaFor("getBulkRunStats");
    const window = { startDate: new Date(0), endDate: new Date() };
    expect(schema.safeParse({ ...window, systemIds: ok }).success).toBe(true);
    expect(schema.safeParse({ ...window, systemIds: tooMany }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ ...window, systemIds: ok, maxBuckets: 2.5 }).success,
    ).toBe(false);
  });
});

describe("configuration-scoped procedures name the id configurationId", () => {
  test("getConfigurationAssignments, resolveEnqueueEnvironments and disassociateSystem", () => {
    expect(
      inputSchemaFor("getConfigurationAssignments").safeParse({
        configurationId: "c1",
      }).success,
    ).toBe(true);
    expect(
      inputSchemaFor("getConfigurationAssignments").safeParse({
        configId: "c1",
      }).success,
    ).toBe(false);
    expect(
      inputSchemaFor("resolveEnqueueEnvironments").safeParse({
        configurationId: "c1",
        systemId: "s1",
      }).success,
    ).toBe(true);
    expect(
      inputSchemaFor("disassociateSystem").safeParse({
        configurationId: "c1",
        systemId: "s1",
      }).success,
    ).toBe(true);
  });
});

describe("configuration create input is bounded", () => {
  const base = {
    name: "check",
    strategyId: "healthcheck-http",
    config: {},
    intervalSeconds: 30,
  };

  test("rejects an oversized name and too many collectors", () => {
    expect(CreateHealthCheckConfigurationSchema.safeParse(base).success).toBe(
      true,
    );
    expect(
      CreateHealthCheckConfigurationSchema.safeParse({
        ...base,
        name: "x".repeat(201),
      }).success,
    ).toBe(false);
    const collectors = Array.from({ length: 51 }, (_, index) => ({
      id: `c${index}`,
      collectorId: "p.collector",
      config: {},
    }));
    expect(
      CreateHealthCheckConfigurationSchema.safeParse({ ...base, collectors })
        .success,
    ).toBe(false);
  });
});

describe("heartbeat window uses startDate / endDate like every other read", () => {
  test("accepts startDate/endDate and rejects the old from/to spelling", () => {
    const startDate = new Date("2026-01-01T00:00:00Z");
    const endDate = new Date("2026-01-01T06:00:00Z");
    expect(
      GetBulkSystemHeartbeatInputSchema.safeParse({
        systemIds: ["a"],
        startDate,
        endDate,
        buckets: 36,
      }).success,
    ).toBe(true);
    expect(
      GetBulkSystemHeartbeatInputSchema.safeParse({
        systemIds: ["a"],
        from: startDate,
        to: endDate,
        buckets: 36,
      }).success,
    ).toBe(false);
  });
});
