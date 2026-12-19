import { describe, expect, it, mock } from "bun:test";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type { SloDowntimeEvent, SloObjective } from "@checkstack/slo-common";
import { SloEngine, type SloBudgetWriter } from "./slo-engine";
import type { SloService } from "./service";
import {
  createSloBudgetWriter,
  createSloEntityRead,
  reevaluateOpenDowntimeBudgets,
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

describe("reevaluateOpenDowntimeBudgets", () => {
  it("publishes every objective with open downtime, isolating failures", async () => {
    const published: string[] = [];
    const failures: string[] = [];
    const result = await reevaluateOpenDowntimeBudgets({
      listObjectiveIds: async () => ["obj-1", "obj-broken", "obj-2"],
      publish: async ({ objectiveId }) => {
        if (objectiveId === "obj-broken") throw new Error("boom");
        published.push(objectiveId);
      },
      onError: ({ objectiveId }) => failures.push(objectiveId),
    });
    expect(result).toEqual({ evaluated: 3 });
    expect(published).toEqual(["obj-1", "obj-2"]);
    expect(failures).toEqual(["obj-broken"]);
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
    await reevaluateOpenDowntimeBudgets({
      listObjectiveIds: async () => ["obj-1"],
      publish: writer.publish,
    });
    expect(transitions).toEqual([{ prev: 30, next: 18 }]);
  });
});

describe("SloEngine budget writes", () => {
  const objective = {
    id: "obj-1",
    systemId: "sys-1",
    dependencyExclusion: "self-only",
    excludedDependencyIds: undefined,
  } as unknown as SloObjective;
  const openEvent = {
    id: "evt-1",
    objectiveId: "obj-1",
    systemId: "sys-1",
    attributionType: "self",
    source: "healthcheck",
  } as unknown as SloDowntimeEvent;

  function engineWith({
    openEvents,
  }: {
    openEvents: SloDowntimeEvent[];
  }) {
    const service = {
      getObjectivesForSystem: mock(async () => [objective]),
      getObjective: mock(async () => objective),
      getOpenDowntimeEventsForObjective: mock(async () => openEvents),
      getOpenDowntimeEvents: mock(async () => openEvents),
      openDowntimeEvent: mock(async () => openEvent),
      closeDowntimeEvent: mock(async () => openEvent),
      getDowntimeForWindow: mock(async () => ({
        totalMinutes: 0,
        selfMinutes: 0,
        upstreamMinutes: 0,
        entries: [],
      })),
    } as unknown as SloService;
    const engine = new SloEngine({
      service,
      signalService: { broadcast: mock(async () => {}) } as never,
      logger: {
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: () => {},
      } as never,
    });
    const calls: string[] = [];
    const writer: SloBudgetWriter = async ({ objectiveId, write }) => {
      calls.push(objectiveId);
      await write();
    };
    engine.setBudgetWriter(writer);
    return { engine, service, calls };
  }

  it("opens downtime through the budget writer", async () => {
    const { engine, service, calls } = engineWith({ openEvents: [] });
    await engine.handleSystemDown({
      systemId: "sys-1",
      getUpstreamHealthStatus: async () => ({
        isHealthy: true,
        systemName: "up",
      }),
    });
    expect(calls).toEqual(["obj-1"]);
    expect(service.openDowntimeEvent).toHaveBeenCalledTimes(1);
  });

  it("closes downtime through the budget writer", async () => {
    const { engine, service, calls } = engineWith({ openEvents: [openEvent] });
    await engine.handleSystemUp({ systemId: "sys-1" });
    expect(calls).toEqual(["obj-1"]);
    expect(service.closeDowntimeEvent).toHaveBeenCalledTimes(1);
  });
});
