import { describe, expect, it } from "bun:test";
import { sloContract } from "@checkstack/slo-common";
import { SloService } from "./service";

/**
 * `updateObjective` through the contract's own input: a field the caller leaves
 * out is not written (no form default fills it in).
 */
const ROW = {
  id: "o1",
  systemId: "S1",
  healthCheckConfigurationId: null,
  target: 99.9,
  windowDays: 30,
  dependencyExclusion: "strict",
  excludedDependencyIds: [],
  excludeMaintenanceWindows: false,
  burnRateWarningPercent: 50,
  burnRateCriticalPercent: 80,
  burnRateFastBurnMultiplier: 5,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

function fakeDb() {
  const sets: Array<Record<string, unknown>> = [];
  const statement = (rows: unknown[]) => {
    const s: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(rows).then(resolve),
      returning: () => Promise.resolve(rows),
      where: () => s,
      from: () => s,
      set: (values: Record<string, unknown>) => {
        sets.push(values);
        return s;
      },
    };
    return s;
  };
  const executor = () => ({
    select: () => statement([ROW]),
    update: () => statement([ROW]),
  });
  return {
    sets,
    db: {
      ...executor(),
      transaction: async <R>(fn: (tx: unknown) => Promise<R>) => fn(executor()),
    },
  };
}

function parse(body: Record<string, unknown>) {
  return sloContract.updateObjective["~orpc"].inputSchema!.parse({
    id: "11111111-1111-4111-8111-111111111111",
    ...body,
  }) as Parameters<SloService["updateObjective"]>[0]["input"];
}

describe("updateObjective keeps the fields it leaves out", () => {
  it("naming only the target writes only the target", async () => {
    const { db, sets } = fakeDb();
    await new SloService(db as never).updateObjective({ input: parse({ target: 99.5 }) });
    const written = { ...sets[0]! };
    delete written.updatedAt;
    expect(written).toEqual({ target: 99.5 });
  });

  it("writes the check that replaces a deleted one", async () => {
    const { db, sets } = fakeDb();
    await new SloService(db as never).updateObjective({
      input: parse({}),
      healthCheckConfigurationId: "hc-new",
    });
    expect(sets[0]).toMatchObject({ healthCheckConfigurationId: "hc-new" });
  });

  it("naming one burn-rate threshold writes only that threshold", async () => {
    const { db, sets } = fakeDb();
    await new SloService(db as never).updateObjective({
      input: parse({ burnRateThresholds: { warningPercent: 40 } }),
    });
    const written = Object.fromEntries(
      Object.entries(sets[0]!).filter(([, value]) => value !== undefined),
    );
    delete written.updatedAt;
    expect(written).toEqual({ burnRateWarningPercent: 40 });
  });
});
