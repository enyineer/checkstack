import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { createOutcomeRegistry } from "@checkstack/automation-backend/src/outcomes/outcome-registry";
import type { DefinedOutcome, EntityHandle, StateOutcomeSpec } from "@checkstack/automation-backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  createAnomalyDetectedOutcome,
  registerAnomalyOutcomes,
  type AnomalyOutcomeDeps,
} from "./automation-outcomes";
import {
  createAnomalyEntityWriter,
  toAnomalyEntityState,
  type AnomalyEntityState,
} from "./anomaly-entity";
import type * as schema from "./schema";

type Row = typeof schema.anomalies.$inferSelect;

function asState(outcome: DefinedOutcome): StateOutcomeSpec {
  if (outcome.shape !== "state") throw new Error("expected a state outcome");
  return outcome;
}

const row = (overrides: Partial<Row> = {}): Row => ({
  id: "an-1",
  systemId: "sys-1",
  configurationId: "cfg-1",
  environmentId: null,
  fieldPath: "collectors.http.latencyMs",
  kind: "spike",
  state: "suspicious",
  direction: "above",
  baselineValue: 100,
  baselineStdDev: 10,
  observedValue: "300",
  deviation: 20,
  suspiciousRunCount: 1,
  confirmationThreshold: 3,
  startedAt: new Date("2026-12-01T10:00:00Z"),
  confirmedAt: null,
  recoveredAt: null,
  suppressedAt: null,
  suppressedValue: null,
  suppressedBaseline: null,
  metadata: null,
  ...overrides,
});

const deps: AnomalyOutcomeDeps = {
  listActiveAnomalyIdsForSystems: async ({ systemIds, environmentIds }) =>
    systemIds.includes("sys-1") && !environmentIds ? ["an-1"] : [],
  latestAnomalyIdForSystem: async ({ systemId }) =>
    systemId === "sys-1" ? "an-last" : undefined,
};

describe("anomaly entity state", () => {
  it("projects a suspicious row as active at suspicious severity", () => {
    expect(toAnomalyEntityState(row())).toEqual({
      systemId: "sys-1",
      environmentId: null,
      configurationId: "cfg-1",
      signal: "collectors.http.latencyMs",
      kind: "spike",
      state: "suspicious",
      active: true,
      suppressed: false,
      severity: "suspicious",
      startedAt: "2026-12-01T10:00:00.000Z",
      confirmedAt: null,
    });
  });

  it("a confirmed row is confirmed; suppression or recovery deactivates it", () => {
    const confirmed = row({
      state: "anomaly",
      confirmedAt: new Date("2026-12-01T10:05:00Z"),
    });
    expect(toAnomalyEntityState(confirmed)).toMatchObject({
      active: true,
      severity: "confirmed",
    });
    expect(
      toAnomalyEntityState({ ...confirmed, suppressedAt: new Date() }),
    ).toMatchObject({ active: false, suppressed: true });
    expect(
      toAnomalyEntityState({ ...confirmed, state: "recovered" }),
    ).toMatchObject({ active: false, severity: "confirmed" });
  });
});

describe("createAnomalyEntityWriter", () => {
  const runner = {
    select: () => ({
      from: () => ({
        where: async () => [row({ state: "anomaly" })],
      }),
    }),
  };
  const db = {
    ...runner,
    transaction: (cb: (tx: unknown) => Promise<unknown>) => cb(runner),
  } as unknown as SafeDatabase<typeof schema>;

  it("runs a write inside handle.mutate and returns the fresh row state", async () => {
    let next: AnomalyEntityState | undefined;
    const handle = {
      mutate: async ({ apply }: { apply: () => Promise<AnomalyEntityState> }) => {
        next = await apply();
        return next;
      },
    } as unknown as EntityHandle<AnomalyEntityState>;
    const apply = mock(async () => {});
    const writer = createAnomalyEntityWriter({
      getHandle: () => handle,
      db,
      logger: { warn: () => {} },
    });
    await writer.write({ id: "an-1", apply });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(next?.state).toBe("anomaly");
  });

  it("routes a deletion through handle.remove", async () => {
    const removed: string[] = [];
    const handle = {
      remove: async ({ id, apply }: { id: string; apply: () => Promise<void> }) => {
        removed.push(id);
        await apply();
      },
    } as unknown as EntityHandle<AnomalyEntityState>;
    const apply = mock(async () => {});
    const writer = createAnomalyEntityWriter({
      getHandle: () => handle,
      db,
      logger: { warn: () => {} },
    });
    await writer.remove({ id: "an-1", apply });
    expect(removed).toEqual(["an-1"]);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("propagates a failed table write and swallows a failure after it", async () => {
    const warn = mock(() => {});
    const failingAfterWrite = {
      mutate: async ({ apply }: { apply: () => Promise<AnomalyEntityState> }) => {
        await apply();
        throw new Error("emit failed");
      },
    } as unknown as EntityHandle<AnomalyEntityState>;
    const writer = createAnomalyEntityWriter({
      getHandle: () => failingAfterWrite,
      db,
      logger: { warn },
    });
    await writer.write({ id: "an-1", apply: async () => {} });
    expect(warn).toHaveBeenCalledTimes(1);
    await expect(
      writer.write({
        id: "an-1",
        apply: async () => {
          throw new Error("db down");
        },
      }),
    ).rejects.toThrow("db down");
  });

  it("writes directly when no handle is bound", async () => {
    const apply = mock(async () => {});
    const writer = createAnomalyEntityWriter({
      getHandle: () => undefined,
      db,
      logger: { warn: () => {} },
    });
    await writer.write({ id: "an-1", apply });
    await writer.remove({ id: "an-1", apply });
    expect(apply).toHaveBeenCalledTimes(2);
  });
});

describe("anomaly outcomes", () => {
  const state = (overrides: Partial<Row> = {}) =>
    toAnomalyEntityState(row(overrides));

  it("anchors to the system and, when present, the environment", () => {
    const outcome = asState(createAnomalyDetectedOutcome(deps));
    expect(outcome.anchor({ entityId: "an-1", state: state() })).toEqual({
      systemIds: ["sys-1"],
    });
    expect(
      outcome.anchor({ entityId: "an-1", state: state({ environmentId: "env-prod" }) }),
    ).toEqual({ systemIds: ["sys-1"], environmentId: "env-prod" });
  });

  it("holds for active anomalies at or above the minimum severity", () => {
    const outcome = asState(createAnomalyDetectedOutcome(deps));
    const confirmed = state({ state: "anomaly", confirmedAt: new Date() });
    expect(outcome.holds({ state: state(), params: { minSeverity: "confirmed" } })).toBe(false);
    expect(outcome.holds({ state: state(), params: { minSeverity: "suspicious" } })).toBe(true);
    expect(outcome.holds({ state: confirmed, params: { minSeverity: "confirmed" } })).toBe(true);
    expect(
      outcome.holds({
        state: state({ state: "anomaly", confirmedAt: new Date(), suppressedAt: new Date() }),
        params: { minSeverity: "suspicious" },
      }),
    ).toBe(false);
    expect(outcome.params?.schema.parse({})).toEqual({ minSeverity: "confirmed" });
  });

  it("lists active anomalies through the service and forwards the env scope", async () => {
    const outcome = asState(createAnomalyDetectedOutcome(deps));
    expect(await outcome.instancesFor?.({ systemIds: ["sys-1"] })).toEqual(["an-1"]);
    expect(
      await outcome.instancesFor?.({ systemIds: ["sys-1"], environmentIds: ["env-x"] }),
    ).toEqual([]);
  });

  it("heldSince is the start or the confirmation, per minimum severity", async () => {
    const outcome = asState(createAnomalyDetectedOutcome(deps));
    const confirmedAt = new Date("2026-12-01T10:05:00Z");
    const confirmed = state({ state: "anomaly", confirmedAt });
    expect(
      await outcome.heldSince?.({
        entityId: "an-1",
        state: confirmed,
        params: { minSeverity: "confirmed" },
      }),
    ).toEqual(confirmedAt);
    expect(
      await outcome.heldSince?.({
        entityId: "an-1",
        state: confirmed,
        params: { minSeverity: "suspicious" },
      }),
    ).toEqual(new Date("2026-12-01T10:00:00Z"));
    expect(
      await outcome.heldSince?.({
        entityId: "an-1",
        state: state({ state: "recovered" }),
        params: { minSeverity: "suspicious" },
      }),
    ).toBeUndefined();
  });

  it("registers through the outcome extension point and survives validation", () => {
    const registry = createOutcomeRegistry();
    registerAnomalyOutcomes({
      outcomes: {
        register: (spec) => registry.register(spec, testPluginMetadata({ pluginId: "anomaly" })),
      },
      deps,
    });
    expect(registry.validate({ knownEntityKinds: ["anomaly"] }).dropped).toEqual([]);
    expect(registry.getOutcomes().map((o) => o.qualifiedId)).toEqual([
      "anomaly.anomaly_detected",
    ]);
  });
});
