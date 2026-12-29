import { describe, expect, it, mock } from "bun:test";
import type { SloDowntimeEvent } from "@checkstack/slo-common";
import { aggregateWindowedDowntime } from "./downtime-window";
import type { SloService } from "./service";
import { SloEngine } from "./slo-engine";
import {
  createEngineHarness,
  createObjective,
  silentLogger,
} from "./slo-engine.test-fakes";

const MINUTE = 60_000;
/** `minutes` ago. */
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

function openEvent(overrides: Partial<SloDowntimeEvent> = {}): SloDowntimeEvent {
  return {
    id: "evt-open",
    objectiveId: "obj-1",
    systemId: "api",
    startTime: ago(120),
    endTime: null,
    durationSeconds: null,
    attributionType: "self",
    upstreamSystemId: null,
    upstreamSystemName: null,
    source: "healthcheck",
    ...overrides,
  };
}

const apiCheck = (overrides = {}) =>
  createObjective({ healthCheckConfigurationId: "api-check", ...overrides });
const ignoresDependencies = (overrides = {}) =>
  createObjective({ dependencyExclusion: "self-only", ...overrides });

describe("downtime of a system", () => {
  it("runs from the moment it went down to the moment it recovered", async () => {
    const { engine, world, events, broadcast } = createEngineHarness();
    const [down, up] = [ago(60), ago(30)];

    world.status.api = "unhealthy";
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: down });
    world.status.api = "healthy";
    await engine.handleHealthChange({ systemId: "api", status: "healthy", at: up });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      startTime: down,
      endTime: up,
      attributionType: "self",
      source: "healthcheck",
    });
    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it("is recorded even when it is over before the change is handled", async () => {
    const { engine, world, events } = createEngineHarness();
    const [down, up] = [ago(60), ago(30)];
    world.status.api = "healthy";

    await engine.handleHealthChange({ systemId: "api", status: "degraded", at: down });
    await engine.handleHealthChange({ systemId: "api", status: "healthy", at: up });

    expect(events).toMatchObject([{ startTime: down, endTime: up }]);
  });

  it("is recorded once when a change is delivered twice", async () => {
    const { engine, world, events } = createEngineHarness();
    const down = ago(60);
    world.status.api = "unhealthy";
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: down });
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: down });
    world.status.api = "healthy";
    await engine.handleHealthChange({ systemId: "api", status: "healthy", at: ago(30) });
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: down });

    expect(events).toHaveLength(1);
  });

  it("opens an event for every objective of the system", async () => {
    const { engine, events } = createEngineHarness({
      objectives: [createObjective(), createObjective({ id: "obj-2" })],
    });
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) });
    expect(events.map((event) => event.objectiveId)).toEqual(["obj-1", "obj-2"]);
  });

  it("does not end when one environment recovers and another is still down", async () => {
    const { engine, world, events } = createEngineHarness({ events: [openEvent()] });
    world.status.api = "unhealthy";
    await engine.handleHealthChange({ systemId: "api", status: "healthy", at: ago(1) });
    expect(events[0]?.endTime).toBeNull();
  });

  it("is not closed by an older recovery", async () => {
    const { engine, world, events } = createEngineHarness({
      events: [openEvent({ startTime: ago(10) })],
    });
    world.status.api = "healthy";
    await engine.handleHealthChange({ systemId: "api", status: "healthy", at: ago(20) });
    expect(events[0]?.endTime).toBeNull();
  });

  it("is opened once by two workers at the same time", async () => {
    const chains = new Map<string, Promise<unknown>>();
    const keys: string[] = [];
    const { engine, world, events } = createEngineHarness({
      advisoryLock: {
        withXactLock: async <T>({ key, fn }: { key: string; fn: () => Promise<T> }) => {
          keys.push(key);
          const run = (chains.get(key) ?? Promise.resolve()).then(fn);
          chains.set(key, run.catch(() => {}));
          return run;
        },
      } as never,
    });
    world.status.api = "unhealthy";
    await Promise.all([
      engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) }),
      engine.reconcileIncidentDowntime({ systemId: "api" }),
    ]);
    expect(events).toHaveLength(1);
    expect(new Set(keys)).toEqual(new Set(["slo.downtime-open:obj-1"]));
  });
});

describe("a system nothing measures", () => {
  it.each(["change", "reconcile", "incident"] as const)(
    "is not down (%s)",
    async (path) => {
      const { engine, world, events } = createEngineHarness();
      world.status.api = "unknown";
      if (path === "change") {
        await engine.handleHealthChange({ systemId: "api", status: "unknown", at: ago(1) });
      } else if (path === "reconcile") {
        await engine.reconcileObjective({ objective: createObjective() });
      } else {
        await engine.reconcileIncidentDowntime({ systemId: "api" });
      }
      expect(events).toEqual([]);
    },
  );

  it("ends the downtime when its only failing check is paused", async () => {
    const { engine, world, events } = createEngineHarness({ events: [openEvent()] });
    const paused = ago(5);
    world.status.api = "unknown";
    await engine.handleHealthChange({ systemId: "api", status: "unknown", at: paused });
    expect(events[0]?.endTime).toEqual(paused);
  });

  it("starts a downtime when its first result is bad", async () => {
    const { engine, world, events } = createEngineHarness();
    world.status.api = "unhealthy";
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) });
    expect(events).toHaveLength(1);
  });

  it("does not count an open event", async () => {
    const { engine, world } = createEngineHarness({ events: [openEvent()] });
    world.status.api = "unknown";
    const status = await engine.computeStatus({ objective: createObjective() });
    expect(status).toMatchObject({ errorBudgetConsumedMinutes: 0, hasOpenDowntime: false });
  });
});

describe("an SLO of one health check", () => {
  it("ignores an outage of another check of the system", async () => {
    const { engine, world, events } = createEngineHarness({ objectives: [apiCheck()] });
    world.status.api = "unhealthy";
    world.checks = { "api-check": "healthy", "nightly-batch": "unhealthy" };

    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) });
    await engine.handleCheckRun({
      systemId: "api",
      configurationId: "nightly-batch",
      runStatus: "unhealthy",
      at: ago(1),
    });
    await engine.reconcileObjective({ objective: apiCheck() });
    await engine.reconcileIncidentDowntime({ systemId: "api" });

    expect(events).toEqual([]);
  });

  it("follows its check while the system stays down", async () => {
    const { engine, world, events } = createEngineHarness({ objectives: [apiCheck()] });
    const run = { systemId: "api", configurationId: "api-check" };
    const [down, up] = [ago(60), ago(30)];
    world.status.api = "unhealthy";
    world.checks = { "api-check": "unhealthy", "nightly-batch": "unhealthy" };
    await engine.handleCheckRun({ ...run, runStatus: "unhealthy", at: down });
    world.checks = { "api-check": "healthy", "nightly-batch": "unhealthy" };
    await engine.handleCheckRun({ ...run, runStatus: "healthy", at: up });

    expect(events).toMatchObject([{ startTime: down, endTime: up }]);
  });

  it("waits until the check itself is down, not just one result", async () => {
    const { engine, world, events } = createEngineHarness({ objectives: [apiCheck()] });
    world.checks = { "api-check": "healthy" };
    await engine.handleCheckRun({
      systemId: "api",
      configurationId: "api-check",
      runStatus: "unhealthy",
      at: ago(1),
    });
    expect(events).toEqual([]);
  });

  it("counts an open event only while its check is down", async () => {
    const { engine, world } = createEngineHarness({
      objectives: [apiCheck()],
      events: [openEvent({ startTime: ago(20) })],
    });
    world.status.api = "unhealthy";
    world.checks = { "api-check": "healthy" };
    const recovered = await engine.computeStatus({ objective: apiCheck() });
    expect(recovered.hasOpenDowntime).toBe(false);
    world.checks = { "api-check": "unhealthy" };
    const down = await engine.computeStatus({ objective: apiCheck() });
    expect(down.hasOpenDowntime).toBe(true);
    expect(down.errorBudgetConsumedMinutes).toBeCloseTo(20, 1);
  });

  it("asks for the recovery time of its check", async () => {
    const { engine, world, events, recoveryTime } = createEngineHarness({
      objectives: [apiCheck()],
      events: [openEvent()],
    });
    world.checks = { "api-check": "healthy" };
    world.recoveredAt = ago(60);
    await engine.reconcileObjective({ objective: apiCheck() });
    expect(recoveryTime).toHaveBeenCalledWith(
      expect.objectContaining({ systemId: "api", configurationId: "api-check" }),
    );
    expect(events[0]?.endTime).toEqual(world.recoveredAt);
  });
});

describe("a dependency that is down", () => {
  const dependencies = { api: ["database", "queue"] };

  it("causes the downtime when it failed first", async () => {
    const { engine, world, events } = createEngineHarness({
      objectives: [ignoresDependencies()],
      dependencies,
    });
    world.status = { api: "unhealthy", database: "unhealthy", queue: "healthy" };
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(10) });

    expect(events).toMatchObject([
      { attributionType: "upstream", upstreamSystemId: "database" },
    ]);
    const status = await engine.computeStatus({ objective: ignoresDependencies() });
    expect(status).toMatchObject({ errorBudgetConsumedMinutes: 0, hasOpenDowntime: false });
    expect(status.errorBudgetConsumedStrictMinutes).toBeCloseTo(10, 1);
  });

  it("causes the rest of the downtime when it fails later", async () => {
    const failed = ago(30);
    const { engine, world, events } = createEngineHarness({
      objectives: [ignoresDependencies()],
      events: [openEvent({ startTime: ago(60), source: "incident" })],
      dependencies,
    });
    world.status = { api: "unhealthy", database: "degraded" };
    await engine.handleUpstreamChange({
      upstreamSystemId: "database",
      downstreamSystemIds: ["api"],
      at: failed,
    });
    expect(events).toMatchObject([
      { attributionType: "self", endTime: failed },
      {
        attributionType: "upstream",
        upstreamSystemId: "database",
        startTime: failed,
        endTime: null,
        source: "incident",
      },
    ]);
  });

  it("hands over to another failing dependency when it recovers", async () => {
    const recovered = ago(30);
    const { engine, world, events } = createEngineHarness({
      objectives: [ignoresDependencies()],
      events: [
        openEvent({ attributionType: "upstream", upstreamSystemId: "database" }),
      ],
      dependencies,
    });
    world.status = { api: "unhealthy", database: "healthy", queue: "unhealthy" };
    await engine.handleUpstreamChange({
      upstreamSystemId: "database",
      downstreamSystemIds: ["api"],
      at: recovered,
    });
    expect(events.at(-1)).toMatchObject({
      attributionType: "upstream",
      upstreamSystemId: "queue",
      startTime: recovered,
    });

    world.status.queue = "healthy";
    const queueRecovered = ago(10);
    await engine.handleUpstreamChange({
      upstreamSystemId: "queue",
      downstreamSystemIds: ["api"],
      at: queueRecovered,
    });
    expect(events.at(-1)).toMatchObject({
      attributionType: "self",
      upstreamSystemId: null,
      startTime: queueRecovered,
    });
  });

  it("stays the cause while another one fails too", async () => {
    const { engine, world, events } = createEngineHarness({
      objectives: [ignoresDependencies()],
      events: [openEvent({ attributionType: "upstream", upstreamSystemId: "queue" })],
      dependencies,
    });
    world.status = { api: "unhealthy", database: "unhealthy", queue: "unhealthy" };
    await engine.handleUpstreamChange({
      upstreamSystemId: "database",
      downstreamSystemIds: ["api"],
      at: ago(1),
    });
    expect(events).toHaveLength(1);
  });

  it("is not a cause while nothing measures it", async () => {
    const { engine, world, events } = createEngineHarness({
      objectives: [ignoresDependencies()],
      dependencies,
    });
    world.status = { api: "unhealthy", database: "unknown" };
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) });
    expect(events[0]?.attributionType).toBe("self");
  });

  it("does not matter when all downtime counts", async () => {
    const { engine, world, events } = createEngineHarness({ dependencies });
    world.status = { api: "unhealthy", database: "unhealthy" };
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) });
    expect(events[0]?.attributionType).toBe("self");
  });
});

describe("a dependency that never counts", () => {
  const strict = createObjective({ excludedDependencyIds: ["payments"] });
  const dependencies = { api: ["payments", "database"] };

  it("does not use up the allowed downtime when everything else counts", async () => {
    const { engine, world, events } = createEngineHarness({
      objectives: [strict],
      events: [openEvent({ startTime: ago(30) })],
      dependencies,
    });
    world.status = { api: "unhealthy", payments: "unhealthy", database: "unhealthy" };
    await engine.handleUpstreamChange({
      upstreamSystemId: "payments",
      downstreamSystemIds: ["api"],
      at: ago(20),
    });
    expect(events.at(-1)?.upstreamSystemId).toBe("payments");

    const status = await engine.computeStatus({ objective: strict });
    expect(status.errorBudgetConsumedMinutes).toBeCloseTo(10, 1);
    expect(status.errorBudgetConsumedStrictMinutes).toBeCloseTo(30, 1);
    expect(status.hasOpenDowntime).toBe(false);
  });

  it("is not excused for a dependency that is not listed", async () => {
    const { engine, world, events } = createEngineHarness({
      objectives: [strict],
      dependencies,
    });
    world.status = { api: "unhealthy", payments: "healthy", database: "unhealthy" };
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(1) });
    expect(events[0]?.attributionType).toBe("self");
  });

  it("also does not count when other dependencies are ignored", async () => {
    const objective = ignoresDependencies({ excludedDependencyIds: ["payments"] });
    const { engine, world } = createEngineHarness({ objectives: [objective], dependencies });
    world.status = { api: "unhealthy", payments: "unhealthy" };
    await engine.handleHealthChange({ systemId: "api", status: "unhealthy", at: ago(9) });
    const status = await engine.computeStatus({ objective });
    expect(status.errorBudgetConsumedMinutes).toBe(0);
  });

  it("applies to an ongoing downtime once it is listed", async () => {
    const { engine, world, events } = createEngineHarness({
      objectives: [strict],
      events: [openEvent()],
      dependencies,
    });
    world.status = { api: "unhealthy", payments: "unhealthy" };
    await engine.reconcileObjective({ objective: strict });
    expect(events.at(-1)?.upstreamSystemId).toBe("payments");
  });
});

describe("a missed recovery", () => {
  it("is closed when the outage really ended", async () => {
    const { engine, world, events } = createEngineHarness({ events: [openEvent()] });
    world.status.api = "healthy";
    world.recoveredAt = ago(30);
    await engine.reconcileObjective({ objective: createObjective() });
    expect(events[0]?.endTime).toEqual(world.recoveredAt);
  });

  it("is left to the recovery event while that may still arrive", async () => {
    const { engine, world, events } = createEngineHarness({ events: [openEvent()] });
    world.status.api = "healthy";
    world.recoveredAt = ago(1);
    await engine.reconcileObjective({ objective: createObjective() });
    expect(events[0]?.endTime).toBeNull();
  });

  it("never erases the outage when its end is not known", async () => {
    const { engine, world, events } = createEngineHarness({ events: [openEvent()] });
    world.status.api = "healthy";
    await engine.reconcileObjective({ objective: createObjective() });
    expect(events).toHaveLength(1);
    expect(events[0]?.endTime?.getTime()).toBeGreaterThan(ago(1).getTime());
  });

  it("does not look for the end of an incident in the check history", async () => {
    const { engine, world, events, recoveryTime } = createEngineHarness({
      events: [openEvent({ source: "incident" })],
    });
    world.status.api = "healthy";
    world.recoveredAt = ago(119);
    await engine.reconcileObjective({ objective: createObjective() });
    expect(recoveryTime).not.toHaveBeenCalled();
    expect(events[0]?.endTime?.getTime()).toBeGreaterThan(ago(1).getTime());
  });
});

describe("health that cannot be read", () => {
  it("changes nothing and says so", async () => {
    const event = openEvent();
    const { engine, world, events } = createEngineHarness({ events: [event] });
    world.healthFails = true;

    const at = ago(1);
    const calls = [
      () => engine.reconcileObjective({ objective: createObjective() }),
      () => engine.reconcileIncidentDowntime({ systemId: "api" }),
      () => engine.handleHealthChange({ systemId: "api", status: "healthy", at }),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow("not available");
    expect(events).toEqual([openEvent({ startTime: event.startTime })]);
  });

  it("does not close a downtime when the history cannot be read", async () => {
    const { engine, world, events, recoveryTime } = createEngineHarness({
      events: [openEvent()],
    });
    world.status.api = "healthy";
    recoveryTime.mockRejectedValueOnce(new Error("no history"));
    await expect(
      engine.reconcileObjective({ objective: createObjective() }),
    ).rejects.toThrow("no history");
    expect(events[0]?.endTime).toBeNull();
  });

  it("leaves a page with the recorded downtime, but gives no numbers to store", async () => {
    const { engine, world } = createEngineHarness({
      events: [openEvent({ startTime: ago(10) })],
    });
    world.healthFails = true;
    const objective = createObjective();
    const shown = await engine.computeStatus({ objective });
    expect(shown.hasOpenDowntime).toBe(true);
    expect(shown.errorBudgetConsumedMinutes).toBeCloseTo(10, 1);
    await expect(
      engine.computeStatus({ objective, requireComplete: true }),
    ).rejects.toThrow("not available");
  });
});

describe("an incident that sets the health of a system", () => {
  it("opens one incident downtime and closes it when it ends", async () => {
    const { engine, world, events } = createEngineHarness();
    engine.setIncidentOverrideResolver(async () => ({ active: true }));
    world.status.api = "unhealthy";
    await engine.reconcileIncidentDowntime({ systemId: "api" });
    await engine.reconcileIncidentDowntime({ systemId: "api" });
    expect(events).toMatchObject([{ source: "incident", endTime: null }]);

    world.status.api = "healthy";
    await engine.reconcileIncidentDowntime({ systemId: "api" });
    expect(events).toHaveLength(1);
    expect(events[0]?.endTime).not.toBeNull();
  });

  it("does not end a downtime while the checks still fail", async () => {
    const { engine, world, events } = createEngineHarness({ events: [openEvent()] });
    world.status.api = "unhealthy";
    await engine.reconcileIncidentDowntime({ systemId: "api" });
    expect(events).toHaveLength(1);
    expect(events[0]?.endTime).toBeNull();
  });
});

describe("reconcileObjective", () => {
  it("records a downtime that is already going on", async () => {
    const { engine, world, events } = createEngineHarness();
    world.status.api = "degraded";
    await engine.reconcileObjective({ objective: createObjective() });
    expect(events).toMatchObject([{ objectiveId: "obj-1", endTime: null }]);
  });

  it("does nothing before the engine is wired", async () => {
    const engine = new SloEngine({
      service: {} as SloService,
      signalService: {} as never,
      logger: silentLogger as never,
    });
    await engine.reconcileObjective({ objective: createObjective() });
  });
});

describe("computeStatus", () => {
  const closed = (minutes: number) =>
    openEvent({ startTime: ago(minutes + 60), endTime: ago(60) });

  it("reports a full budget without downtime and reads no health", async () => {
    const { engine, readHealth } = createEngineHarness();
    const status = await engine.computeStatus({ objective: createObjective() });
    expect(status).toMatchObject({
      currentAvailability: 100,
      errorBudgetRemainingPercent: 100,
      isBreaching: false,
      hasOpenDowntime: false,
    });
    expect(readHealth).not.toHaveBeenCalled();
  });

  it("is missed when more than the allowed downtime was used", async () => {
    const { engine } = createEngineHarness({ events: [closed(60)] });
    const status = await engine.computeStatus({ objective: createObjective() });
    expect(status).toMatchObject({ errorBudgetRemainingPercent: 0, isBreaching: true });
  });

  it("has nothing left of a 100% target after any downtime", async () => {
    const objective = createObjective({ target: 100 });
    const missed = createEngineHarness({ events: [closed(120)] });
    expect(await missed.engine.computeStatus({ objective })).toMatchObject({
      errorBudgetRemainingPercent: 0,
      isBreaching: true,
    });
    const met = createEngineHarness();
    expect(await met.engine.computeStatus({ objective })).toMatchObject({
      errorBudgetRemainingPercent: 100,
      isBreaching: false,
    });
  });
});

describe("SloEngine maintenance-window exclusion", () => {

  // A service whose getDowntimeForWindow honors the maintenanceWindows arg by
  // running the real aggregation over one 60-minute closed outage ending at the
  // window end. No open events, so the outage is counted from history.
  function createMaintenanceAwareService(): SloService {
    return {
      getOpenDowntimeEventsForObjective: mock(() => Promise.resolve([])),
      getDowntimeForWindow: mock(
        (args: {
          windowStart: Date;
          windowEnd: Date;
          maintenanceWindows?: Array<{ startAt: Date; endAt: Date }>;
        }) =>
          Promise.resolve(
            aggregateWindowedDowntime({
              events: [
                {
                  startTime: new Date(args.windowEnd.getTime() - 60 * MINUTE),
                  endTime: args.windowEnd,
                  attributionType: "self",
                  upstreamSystemId: null,
                  upstreamSystemName: null,
                },
              ],
              windowStart: args.windowStart,
              windowEnd: args.windowEnd,
              now: args.windowEnd,
              maintenanceWindows: args.maintenanceWindows,
            }),
          ),
      ),
    } as unknown as SloService;
  }

  function buildEngine() {
    const engine = new SloEngine({
      service: createMaintenanceAwareService(),
      signalService: { broadcast: async () => {} } as never,
      logger: silentLogger as never,
    });
    return engine;
  }

  // A maintenance window covering the FIRST 30 of the outage's 60 minutes,
  // reported with the given status. `to` is the budget window end (`now`).
  const halfCoveringWindow =
    (status: string) =>
    async ({ to }: { systemId: string; from: Date; to: Date }) => [
      {
        startAt: new Date(to.getTime() - 60 * MINUTE),
        endAt: new Date(to.getTime() - 30 * MINUTE),
        status,
      },
    ];

  it("counts the full outage when exclusion is OFF", async () => {
    const engine = buildEngine();
    engine.setMaintenanceWindowsResolver(halfCoveringWindow("completed"));
    const objective = createObjective({
      dependencyExclusion: "strict",
      excludeMaintenanceWindows: false,
    });
    const status = await engine.computeStatus({ objective });
    expect(status.errorBudgetConsumedMinutes).toBeCloseTo(60, 5);
  });

  it("subtracts a COMPLETED maintenance window overlapping the trailing budget window", async () => {
    const engine = buildEngine();
    engine.setMaintenanceWindowsResolver(halfCoveringWindow("completed"));
    const objective = createObjective({
      dependencyExclusion: "strict",
      excludeMaintenanceWindows: true,
    });
    const status = await engine.computeStatus({ objective });
    // 60 minutes of outage minus the 30 minutes under maintenance.
    expect(status.errorBudgetConsumedMinutes).toBeCloseTo(30, 5);
  });

  it("does NOT subtract a CANCELLED maintenance window", async () => {
    const engine = buildEngine();
    engine.setMaintenanceWindowsResolver(halfCoveringWindow("cancelled"));
    const objective = createObjective({
      dependencyExclusion: "strict",
      excludeMaintenanceWindows: true,
    });
    const status = await engine.computeStatus({ objective });
    expect(status.errorBudgetConsumedMinutes).toBeCloseTo(60, 5);
  });

  it("keeps consumed budget stable (monotonic) across scheduled -> completed", async () => {
    const objective = createObjective({
      dependencyExclusion: "strict",
      excludeMaintenanceWindows: true,
    });

    const scheduledEngine = buildEngine();
    scheduledEngine.setMaintenanceWindowsResolver(
      halfCoveringWindow("scheduled"),
    );
    const scheduled = await scheduledEngine.computeStatus({ objective });

    const completedEngine = buildEngine();
    completedEngine.setMaintenanceWindowsResolver(
      halfCoveringWindow("completed"),
    );
    const completed = await completedEngine.computeStatus({ objective });

    // The same window is subtracted regardless of its (non-cancelled) status,
    // so the number does not jump when the window transitions to completed.
    expect(completed.errorBudgetConsumedMinutes).toBeCloseTo(
      scheduled.errorBudgetConsumedMinutes,
      5,
    );
    expect(completed.errorBudgetConsumedMinutes).toBeCloseTo(30, 5);
  });
});

describe("planned maintenance that cannot be read", () => {
  it("is left out of a page, but gives no numbers to store", async () => {
    const { engine } = createEngineHarness();
    engine.setMaintenanceWindowsResolver(async () => {
      throw new Error("no maintenance data");
    });
    const objective = createObjective({ excludeMaintenanceWindows: true });
    expect((await engine.computeStatus({ objective })).currentAvailability).toBe(100);
    await expect(
      engine.computeStatus({ objective, requireComplete: true }),
    ).rejects.toThrow("no maintenance data");
  });
});

describe("the periodic reconcile of many objectives", () => {
  const objectives = [
    createObjective({ id: "a1", systemId: "api", dependencyExclusion: "self-only" }),
    createObjective({ id: "w1", systemId: "web" }),
    createObjective({ id: "a2", systemId: "api", dependencyExclusion: "self-only" }),
  ];

  it("reads the health of a system once for all its objectives", async () => {
    const { engine, world, events, readHealth } = createEngineHarness({
      objectives,
      dependencies: { api: ["database"] },
    });
    world.status = { api: "unhealthy", web: "healthy", database: "unhealthy" };
    await engine.reconcileObjectives({ objectives });
    expect(events.map((e) => [e.objectiveId, e.upstreamSystemId])).toEqual([
      ["a1", "database"],
      ["a2", "database"],
    ]);

    // Nothing left to repair, though the outage goes on.
    readHealth.mockClear();
    await engine.reconcileObjectives({ objectives });
    expect(readHealth.mock.calls.map(([id]) => id)).toEqual(["api", "database", "web"]);

    // The next pass asks again.
    world.status.api = "healthy";
    await engine.reconcileObjectives({ objectives });
    expect(events.every((event) => event.endTime !== null)).toBe(true);
  });

  /** Let `change` happen, with its event, right after a1 was handled. */
  const duringFirstObjective = ({
    harness,
    change,
  }: {
    harness: ReturnType<typeof createEngineHarness>;
    change: () => Promise<void>;
  }) => {
    harness.broadcast.mockImplementationOnce(change);
    return harness.engine.reconcileObjectives({ objectives });
  };

  it("opens no downtime for a system that recovers during the pass", async () => {
    const harness = createEngineHarness({ objectives });
    const { engine, world, events } = harness;
    world.status = { api: "unhealthy", web: "healthy" };
    await duringFirstObjective({
      harness,
      change: async () => {
        world.status.api = "healthy";
        await engine.handleHealthChange({
          systemId: "api",
          status: "healthy",
          at: new Date(),
        });
      },
    });
    expect(events.map((event) => event.objectiveId)).toEqual(["a1"]);
    expect(events[0]?.endTime).not.toBeNull();
  });

  it("closes no downtime of a system that fails during the pass", async () => {
    const harness = createEngineHarness({
      objectives,
      events: [
        {
          id: "missed",
          objectiveId: "a1",
          systemId: "api",
          startTime: new Date(Date.now() - 3_600_000),
          endTime: null,
          durationSeconds: null,
          attributionType: "self",
          upstreamSystemId: null,
          upstreamSystemName: null,
          source: "healthcheck",
        },
      ],
    });
    const { engine, world, events } = harness;
    world.status = { api: "healthy", web: "healthy" };
    await duringFirstObjective({
      harness,
      change: async () => {
        world.status.api = "unhealthy";
        await engine.handleHealthChange({
          systemId: "api",
          status: "unhealthy",
          at: new Date(),
        });
      },
    });
    const open = events.filter((event) => event.endTime === null);
    expect(open.map((event) => event.objectiveId).toSorted()).toEqual(["a1", "a2"]);
  });

  it("goes on after a system whose health cannot be read", async () => {
    const { engine, world, events, readHealth } = createEngineHarness({ objectives });
    world.status = { web: "unhealthy" };
    readHealth.mockRejectedValueOnce(new Error("no health"));
    const failed: string[] = [];
    await engine.reconcileObjectives({
      objectives,
      onError: ({ objectiveId }) => failed.push(objectiveId),
    });
    expect(failed).toEqual(["a1", "a2"]);
    expect(events.map((event) => event.objectiveId)).toEqual(["w1"]);
  });
});
