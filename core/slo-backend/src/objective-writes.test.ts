import { describe, expect, it, mock } from "bun:test";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Hook } from "@checkstack/common";
import { sloResourceTypes, type SloObjective } from "@checkstack/slo-common";
import {
  changedObjectiveFields,
  createSloObjectiveWrites,
  deleteObjectivesOfSystem,
  type SloWriteService,
} from "./objective-writes";
import { createWriteSideEffectFakes } from "./objective-writes.test-fakes";

function objective(overrides: Partial<SloObjective> = {}): SloObjective {
  return {
    id: "slo-1",
    systemId: "sys-1",
    healthCheckConfigurationId: null,
    target: 99.9,
    windowDays: 30,
    dependencyExclusion: "strict",
    excludedDependencyIds: [],
    excludeMaintenanceWindows: false,
    burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 5 },
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

/** The transaction handle the fake service hands its `inTransaction` hook. */
const TX = { execute: async () => {} };

type HookOptions = { inTransaction?: (args: Record<string, unknown>) => Promise<void> };

function setup({
  stored = objective(),
  updated = stored,
  deleted = true,
}: {
  stored?: SloObjective | undefined;
  updated?: SloObjective | undefined;
  deleted?: boolean;
} = {}) {
  const emitted: Array<{ id: string; payload: unknown; tx?: unknown }> = [];
  const emitHook: EmitHookFn = async ({ hook, payload, tx }) => {
    emitted.push({ id: (hook as Hook<unknown>).id, payload, tx });
  };
  // Like the real service: the hook runs last, on the write's transaction.
  const service = {
    createObjective: mock(async ({ inTransaction }: HookOptions) => {
      await inTransaction?.({ tx: TX, id: "slo-1" });
      return objective();
    }),
    updateObjective: mock(async ({ inTransaction }: HookOptions) => {
      if (updated) await inTransaction?.({ tx: TX, objective: updated });
      return updated;
    }),
    deleteObjective: mock(async ({ inTransaction }: HookOptions) => {
      if (deleted) await inTransaction?.({ tx: TX });
      return deleted;
    }),
    getObjective: mock(async () => stored),
  } satisfies Record<string, unknown> as unknown as SloWriteService;
  const writes = createSloObjectiveWrites({
    service,
    ...createWriteSideEffectFakes(),
    listAssignedCheckIds: async () => [],
    emitHook,
  });
  return { emitted, writes, service };
}

const logger = { warn: () => {} };
const createInput = { systemId: "sys-1", target: 99.9, windowDays: 30 } as never;

describe("SLO objective lifecycle emission", () => {
  it("create emits core.resource.created for the slo type", async () => {
    const { emitted, writes } = setup();
    await writes.create({ input: createInput, logger });
    expect(emitted).toEqual([
      {
        id: "core.resource.created",
        payload: { resourceType: sloResourceTypes.slo, ids: ["slo-1"] },
        tx: TX,
      },
    ]);
  });

  it("a failing create emits nothing", async () => {
    const { emitted, writes, service } = setup();
    (service.createObjective as ReturnType<typeof mock>).mockImplementationOnce(
      async () => {
        throw new Error("db exploded");
      },
    );
    await expect(writes.create({ input: createInput, logger })).rejects.toThrow();
    expect(emitted).toEqual([]);
  });

  it("a write that fails after the event was recorded rejects, so the event rolls back with it", async () => {
    const { writes, service } = setup();
    (service.deleteObjective as ReturnType<typeof mock>).mockImplementationOnce(
      async ({ inTransaction }: HookOptions) => {
        await inTransaction?.({ tx: TX });
        throw new Error("commit failed");
      },
    );
    await expect(writes.delete({ id: "slo-1" })).rejects.toThrow("commit failed");
  });

  it("update emits core.resource.updated with the changed fields", async () => {
    const { emitted, writes } = setup({ updated: objective({ target: 99.99, windowDays: 7 }) });
    await writes.update({ input: { id: "slo-1", target: 99.99, windowDays: 7 } as never });
    expect(emitted).toEqual([
      {
        id: "core.resource.updated",
        payload: {
          resourceType: sloResourceTypes.slo,
          ids: ["slo-1"],
          changedFields: ["target", "windowDays"],
        },
        tx: TX,
      },
    ]);
  });

  it("an update that changes nothing, or hits a missing objective, emits nothing", async () => {
    const same = setup();
    await same.writes.update({ input: { id: "slo-1", target: 99.9 } as never });
    expect(same.emitted).toEqual([]);

    const missing = setup({ stored: undefined, updated: undefined });
    await missing.writes.update({ input: { id: "slo-x" } as never });
    expect(missing.emitted).toEqual([]);
  });

  it("delete emits core.resource.deleted only when the objective was deleted", async () => {
    const done = setup();
    await done.writes.delete({ id: "slo-1" });
    expect(done.emitted).toEqual([
      {
        id: "core.resource.deleted",
        payload: { resourceType: sloResourceTypes.slo, ids: ["slo-1"] },
        tx: TX,
      },
    ]);

    const missing = setup({ deleted: false });
    await missing.writes.delete({ id: "slo-x" });
    expect(missing.emitted).toEqual([]);
  });
});

describe("changedObjectiveFields", () => {
  it("compares nested thresholds by value", () => {
    expect(
      changedObjectiveFields({
        before: objective(),
        after: objective({
          burnRateThresholds: { warningPercent: 40, criticalPercent: 80, fastBurnMultiplier: 5 },
        }),
      }),
    ).toEqual(["burnRateThresholds"]);
  });
});

describe("deleteObjectivesOfSystem", () => {
  const deleteOf = (ids: string[]) => async ({
    inTransaction,
  }: {
    inTransaction?: (args: { tx: never; ids: string[] }) => Promise<void>;
  }) => {
    await inTransaction?.({ tx: TX as never, ids });
    return ids;
  };

  it("announces the ids that were deleted with the system, on the delete's tx, and nothing when none were", async () => {
    const emitted: Array<{ id: string; payload: unknown; tx?: unknown }> = [];
    const emitHook: EmitHookFn = async ({ hook, payload, tx }) => {
      emitted.push({ id: (hook as Hook<unknown>).id, payload, tx });
    };
    await deleteObjectivesOfSystem({
      service: { deleteObjectivesForSystem: deleteOf(["slo-1", "slo-2"]) },
      emitHook,
      systemId: "sys-1",
    });
    expect(emitted).toEqual([
      {
        id: "core.resource.deleted",
        payload: { resourceType: sloResourceTypes.slo, ids: ["slo-1", "slo-2"] },
        tx: TX,
      },
    ]);

    emitted.length = 0;
    await deleteObjectivesOfSystem({
      service: { deleteObjectivesForSystem: deleteOf([]) },
      emitHook,
      systemId: "sys-2",
    });
    expect(emitted).toEqual([]);
  });

  it("a delete that fails emits nothing and rejects", async () => {
    const emitted: unknown[] = [];
    await expect(
      deleteObjectivesOfSystem({
        service: {
          deleteObjectivesForSystem: async () => {
            throw new Error("delete failed");
          },
        },
        emitHook: async (event) => {
          emitted.push(event);
        },
        systemId: "sys-1",
      }),
    ).rejects.toThrow("delete failed");
    expect(emitted).toEqual([]);
  });
});

describe("objective writes and the downtime of the new settings", () => {
  it("an edit is saved and its budget re-evaluated although the health cannot be read", async () => {
    const fakes = createWriteSideEffectFakes();
    fakes.reconcileObjective.mockImplementation(async () => {
      throw new Error("health unreachable");
    });
    const stricter = objective({ target: 99.99 });
    const writes = createSloObjectiveWrites({
      service: {
        getObjective: async () => objective(),
        updateObjective: async () => stricter,
      } satisfies Record<string, unknown> as unknown as SloWriteService,
      ...fakes,
      listAssignedCheckIds: async () => [],
      emitHook: async () => {},
    });
    const saved = await writes.update({ input: { id: "slo-1", target: 99.99 } as never });
    expect(saved).toEqual(stricter);
    expect(fakes.publishBudget).toHaveBeenCalledWith({ objectiveId: "slo-1" });
    expect(fakes.logger.warn).toHaveBeenCalledTimes(1);
  });
});
