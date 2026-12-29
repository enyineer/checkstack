import { describe, expect, it, mock } from "bun:test";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type { SloBudgetWriter, SloEngine } from "./slo-engine";
import { createEngineHarness, createObjective } from "./slo-engine.test-fakes";
import type { SloService } from "./service";
import {
  createSloBudgetWriter,
  createSloEntityRead,
  reconcileSloObjectives,
  type SloEntitySerializer,
  type SloEntityState,
} from "./slo-entity";

/** A live evaluation with a fixed availability (only the budget matters here). */
function live(budgetRemainingPercent: number) {
  return { budgetRemainingPercent, availability: 99.5 };
}

/** An in-memory slice of SloService: objective, streak, published budget. */
function fakeService(initialBudget?: number) {
  const published = new Map<
    string,
    { budgetRemainingPercent: number; evaluatedAt: Date }
  >();
  if (initialBudget !== undefined) {
    published.set("obj-1", {
      budgetRemainingPercent: initialBudget,
      evaluatedAt: new Date(0),
    });
  }
  const service = {
    getObjective: async ({ id }: { id: string }) =>
      id === "obj-1" ? { id, systemId: "sys-1", target: 99.9 } : undefined,
    getStreak: async () => ({ currentStreak: 0, bestStreak: 0 }),
    getBudgetEvaluations: async (ids: ReadonlyArray<string>) =>
      new Map(
        ids.flatMap((id) => {
          const row = published.get(id);
          return row ? [[id, { ...row }] as const] : [];
        }),
      ),
    publishBudgetEvaluation: async ({
      objectiveId,
      budgetRemainingPercent,
      evaluatedAt,
    }: {
      objectiveId: string;
      budgetRemainingPercent: number;
      evaluatedAt: Date;
    }) => {
      const current = published.get(objectiveId);
      if (current && current.evaluatedAt > evaluatedAt) return;
      published.set(objectiveId, { budgetRemainingPercent, evaluatedAt });
    },
  } as unknown as SloService;
  return { service, published };
}

/**
 * A handle that behaves like the framework's: snapshot `prev` via the real
 * read, run `apply`, record a transition when the budget changed.
 */
function recordingHandle(service: SloService) {
  const read = createSloEntityRead({
    service,
    engine: {
      computeStatus: async () => {
        throw new Error("prev must come from the published budget");
      },
    } as unknown as SloEngine,
  });
  const transitions: Array<{ prev: number | undefined; next: number }> = [];
  const handle = {
    mutate: async ({
      id,
      apply,
    }: {
      id: string;
      apply: () => Promise<SloEntityState>;
    }) => {
      const prev = (await read([id]))[id];
      // Yield so concurrent mutations interleave when nothing serializes them.
      await new Promise((resolve) => setTimeout(resolve, 5));
      const next = await apply();
      if (prev?.budgetRemainingPercent !== next.budgetRemainingPercent) {
        transitions.push({
          prev: prev?.budgetRemainingPercent,
          next: next.budgetRemainingPercent,
        });
      }
      return next;
    },
  } as unknown as EntityHandle<SloEntityState>;
  return { handle, transitions };
}

/** A per-key mutex, standing in for `withXactLock`. */
function mutexSerializer(): SloEntitySerializer {
  const tails = new Map<string, Promise<unknown>>();
  return async ({ objectiveId, fn }) => {
    const previous = tails.get(objectiveId) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    tails.set(
      objectiveId,
      run.catch(() => undefined),
    );
    return run;
  };
}

const noLock: SloEntitySerializer = ({ fn }) => fn();

describe("createSloBudgetWriter", () => {
  it("publishes the new budget through handle.mutate after the write", async () => {
    const { service } = fakeService(40);
    const { handle, transitions } = recordingHandle(service);
    const write = mock(async () => {});
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => live(10),
      serialize: noLock,
    });
    await writer.write({ objectiveId: "obj-1", write });
    expect(write).toHaveBeenCalledTimes(1);
    expect(transitions).toEqual([{ prev: 40, next: 10 }]);
  });

  it("records only a baseline on the first evaluation", async () => {
    const { service, published } = fakeService();
    const { handle, transitions } = recordingHandle(service);
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => live(70),
      serialize: noLock,
    });
    await writer.publish({ objectiveId: "obj-1" });
    expect(transitions).toEqual([]);
    expect(published.get("obj-1")?.budgetRemainingPercent).toBe(70);
  });

  it("two concurrent evaluations emit one transition when serialized", async () => {
    const { service } = fakeService(40);
    const { handle, transitions } = recordingHandle(service);
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => live(10),
      serialize: mutexSerializer(),
    });
    await Promise.all([
      writer.publish({ objectiveId: "obj-1" }),
      writer.publish({ objectiveId: "obj-1" }),
    ]);
    expect(transitions).toEqual([{ prev: 40, next: 10 }]);
  });

  it("would emit the transition twice without the lock (control)", async () => {
    const { service } = fakeService(40);
    const { handle, transitions } = recordingHandle(service);
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => live(10),
      serialize: noLock,
    });
    await Promise.all([
      writer.publish({ objectiveId: "obj-1" }),
      writer.publish({ objectiveId: "obj-1" }),
    ]);
    expect(transitions).toHaveLength(2);
  });

  it("computes the live budget outside the critical section", async () => {
    const { service } = fakeService(40);
    const { handle } = recordingHandle(service);
    const events: string[] = [];
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => {
        events.push("compute");
        return live(10);
      },
      serialize: async ({ fn }) => {
        events.push("lock");
        return fn();
      },
    });
    await writer.publish({ objectiveId: "obj-1" });
    expect(events).toEqual(["compute", "lock"]);
  });

  it("propagates a failed downtime write and swallows a failed publish", async () => {
    const { service } = fakeService(40);
    const onError = mock(() => {});
    const writer = createSloBudgetWriter({
      getHandle: () =>
        ({
          mutate: async () => {
            throw new Error("emit failed");
          },
        }) as unknown as EntityHandle<SloEntityState>,
      service,
      computeLiveBudget: async () => live(10),
      serialize: noLock,
      onError,
    });
    await expect(
      writer.write({
        objectiveId: "obj-1",
        write: async () => {
          throw new Error("db down");
        },
      }),
    ).rejects.toThrow("db down");
    expect(onError).not.toHaveBeenCalled();
    await writer.write({ objectiveId: "obj-1", write: async () => {} });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("runs the write without publishing when no handle is bound", async () => {
    const { service, published } = fakeService(40);
    const write = mock(async () => {});
    const writer = createSloBudgetWriter({
      getHandle: () => undefined,
      service,
      computeLiveBudget: async () => live(10),
      serialize: noLock,
    });
    await writer.write({ objectiveId: "obj-1", write });
    expect(write).toHaveBeenCalledTimes(1);
    expect(published.get("obj-1")?.budgetRemainingPercent).toBe(40);
  });

  it("hands every published evaluation (the baseline one too) to onPublished", async () => {
    // Baseline: nothing published yet; then a second evaluation goes through
    // the entity. Both reach onPublished, which reports the breach problem.
    const { service } = fakeService();
    const { handle } = recordingHandle(service);
    const budgets = [5, -3];
    const onPublished = mock(async (_args: { objectiveId: string; budgetRemainingPercent: number }) => {});
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => {
        const next = budgets.shift();
        return next === undefined ? undefined : live(next);
      },
      serialize: noLock,
      onPublished,
    });
    await writer.publish({ objectiveId: "obj-1" });
    await writer.publish({ objectiveId: "obj-1" });
    expect(onPublished.mock.calls.map((c) => c[0].budgetRemainingPercent)).toEqual([5, -3]);
    expect(onPublished.mock.calls.map((c) => (c[0] as { availability?: number }).availability)).toEqual([
      99.5, 99.5,
    ]);
  });

  it("a failing onPublished is routed to onError, never thrown", async () => {
    const { service } = fakeService(40);
    const { handle } = recordingHandle(service);
    const onError = mock(() => {});
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => live(10),
      serialize: noLock,
      onPublished: async () => {
        throw new Error("problems down");
      },
      onError,
    });
    await writer.publish({ objectiveId: "obj-1" });
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe("reconcileSloObjectives", () => {
  it("repairs every objective and publishes the ones that move, isolating failures", async () => {
    const published: string[] = [];
    const failures: string[] = [];
    const reconciled: string[] = [];
    const objectives = ["obj-1", "obj-broken", "obj-2", "obj-idle"].map((id) =>
      createObjective({ id }),
    );
    const result = await reconcileSloObjectives({
      service: {
        listObjectives: async () => objectives,
        listObjectiveIdsWithOpenDowntime: async () => ["obj-1", "obj-broken"],
        listExhaustedObjectiveIds: async () => ["obj-1", "obj-2"],
      },
      engine: {
        reconcileObjectives: async ({ objectives: all, onError }) => {
          for (const { id } of all) {
            if (id === "obj-1") onError?.({ objectiveId: id, error: new Error("no health") });
            else reconciled.push(id);
          }
        },
      },
      publish: async ({ objectiveId }) => {
        if (objectiveId === "obj-broken") throw new Error("boom");
        published.push(objectiveId);
      },
      onError: ({ objectiveId }) => failures.push(objectiveId),
    });
    expect(result).toEqual({ evaluated: 3 });
    expect(published).toEqual(["obj-1", "obj-2"]);
    expect(reconciled).toEqual(["obj-broken", "obj-2", "obj-idle"]);
    expect(failures).toEqual(["obj-1", "obj-broken"]);
  });

  it("detects a crossing during an ongoing outage on the next tick", async () => {
    const { service } = fakeService(30);
    const { handle, transitions } = recordingHandle(service);
    let liveBudget = 30;
    const writer = createSloBudgetWriter({
      getHandle: () => handle,
      service,
      computeLiveBudget: async () => live(liveBudget),
      serialize: noLock,
    });
    // The outage keeps consuming budget; no downtime write happens.
    liveBudget = 18;
    await writer.publish({ objectiveId: "obj-1" });
    expect(transitions).toEqual([{ prev: 30, next: 18 }]);
  });
});

describe("reconcileSloObjectives", () => {
  const objectives = [
    createObjective({ id: "open" }),
    createObjective({ id: "exhausted" }),
    createObjective({ id: "calm" }),
  ];
  const service = {
    listObjectives: async () => objectives,
    listObjectiveIdsWithOpenDowntime: async () => ["open"],
    listExhaustedObjectiveIds: async () => ["open", "exhausted"],
  };

  it("repairs every objective, then re-evaluates those whose budget moves by itself", async () => {
    const steps: string[] = [];
    await reconcileSloObjectives({
      service,
      engine: {
        reconcileObjectives: async ({ objectives: all }) => {
          for (const { id } of all) steps.push(`repair ${id}`);
        },
      },
      publish: async ({ objectiveId }) => {
        steps.push(`publish ${objectiveId}`);
      },
    });
    expect(steps).toEqual([
      "repair open",
      "repair exhausted",
      "repair calm",
      "publish open",
      "publish exhausted",
    ]);
  });

  it("goes on after a failure of one objective", async () => {
    const failed: string[] = [];
    const published: string[] = [];
    await reconcileSloObjectives({
      service,
      engine: {
        reconcileObjectives: async ({ onError }) => {
          onError?.({ objectiveId: "open", error: new Error("health is not available") });
        },
      },
      publish: async ({ objectiveId }) => {
        published.push(objectiveId);
      },
      onError: ({ objectiveId }) => failed.push(objectiveId),
    });
    expect(failed).toEqual(["open"]);
    expect(published).toEqual(["open", "exhausted"]);
  });
});

describe("SloEngine budget writes", () => {
  it("opens and closes downtime through the budget writer", async () => {
    const { engine, world, events } = createEngineHarness();
    const calls: string[] = [];
    const writer: SloBudgetWriter = async ({ objectiveId, write }) => {
      await write();
      calls.push(`${objectiveId}: ${events.at(-1)?.endTime ? "closed" : "open"}`);
    };
    engine.setBudgetWriter(writer);

    world.status.api = "unhealthy";
    await engine.handleHealthChange({
      systemId: "api",
      status: "unhealthy",
      at: new Date(Date.now() - 1000),
    });
    world.status.api = "healthy";
    await engine.handleHealthChange({ systemId: "api", status: "healthy", at: new Date() });

    expect(calls).toEqual(["obj-1: open", "obj-1: closed"]);
  });

  it("publishes on request without a downtime write", async () => {
    const { engine, events } = createEngineHarness();
    const published: string[] = [];
    engine.setBudgetWriter(async ({ objectiveId, write }) => {
      await write();
      published.push(objectiveId);
    });
    await engine.publishBudget({ objectiveId: "obj-1" });
    expect(published).toEqual(["obj-1"]);
    expect(events).toEqual([]);
  });
});
