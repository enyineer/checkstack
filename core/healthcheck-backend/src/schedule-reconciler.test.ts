import { afterEach, describe, it, expect, mock, spyOn } from "bun:test";
import * as runReads from "./run-reads";
import {
  closeUnwatchedHealthCheckProblems,
  computeStartDelay,
  createReconcileJob,
  planReconcile,
  reconcileAfterChange,
  reconcileHealthCheckJobs,
  type DesiredJob,
} from "./schedule-reconciler";
import { setHealthProblemHandle } from "./problem-reporter";
import { computeScheduleJitterSeconds } from "./schedule-jitter";
import {
  encodeHealthCheckJobId,
  type HealthCheckJobPayload,
} from "./queue-executor";

afterEach(() => {
  mock.restore();
});

function desiredJob(props: {
  configId: string;
  systemId: string;
  environmentId: string | null;
  intervalSeconds: number;
}): DesiredJob {
  const jobId = encodeHealthCheckJobId({
    configId: props.configId,
    systemId: props.systemId,
    environmentId: props.environmentId,
  });
  return {
    jobId,
    payload: {
      configId: props.configId,
      systemId: props.systemId,
      environmentId: props.environmentId,
    },
    intervalSeconds: props.intervalSeconds,
    jitterKey: jobId,
  };
}

describe("planReconcile (pure diff)", () => {
  it("schedules desired jobs that do not exist yet", () => {
    const a = desiredJob({
      configId: "c1",
      systemId: "s1",
      environmentId: "prod",
      intervalSeconds: 30,
    });
    const plan = planReconcile({
      desired: [a],
      actualJobIds: new Set(),
      actualIntervalsById: new Map(),
      inScope: () => true,
    });
    expect(plan.toSchedule).toEqual([a]);
    expect(plan.toReschedule).toEqual([]);
    expect(plan.toCancel).toEqual([]);
  });

  it("leaves an unchanged existing job alone (no reschedule)", () => {
    const a = desiredJob({
      configId: "c1",
      systemId: "s1",
      environmentId: "prod",
      intervalSeconds: 30,
    });
    const plan = planReconcile({
      desired: [a],
      actualJobIds: new Set([a.jobId]),
      actualIntervalsById: new Map([[a.jobId, 30]]),
      inScope: () => true,
    });
    expect(plan.toSchedule).toEqual([]);
    expect(plan.toReschedule).toEqual([]);
    expect(plan.toCancel).toEqual([]);
  });

  it("reschedules an existing job only when its interval changed", () => {
    const a = desiredJob({
      configId: "c1",
      systemId: "s1",
      environmentId: "prod",
      intervalSeconds: 60,
    });
    const plan = planReconcile({
      desired: [a],
      actualJobIds: new Set([a.jobId]),
      actualIntervalsById: new Map([[a.jobId, 30]]),
      inScope: () => true,
    });
    expect(plan.toSchedule).toEqual([]);
    expect(plan.toReschedule).toEqual([a]);
    expect(plan.toCancel).toEqual([]);
  });

  it("cancels orphaned health-check jobs on a full reconcile", () => {
    const a = desiredJob({
      configId: "c1",
      systemId: "s1",
      environmentId: "prod",
      intervalSeconds: 30,
    });
    const orphan = encodeHealthCheckJobId({
      configId: "c9",
      systemId: "s9",
      environmentId: "staging",
    });
    const plan = planReconcile({
      desired: [a],
      actualJobIds: new Set([a.jobId, orphan]),
      actualIntervalsById: new Map([[a.jobId, 30]]),
      inScope: () => true,
    });
    expect(plan.toSchedule).toEqual([]);
    expect(plan.toCancel).toEqual([orphan]);
  });

  it("never cancels a non-health-check job even if it is not desired", () => {
    const a = desiredJob({
      configId: "c1",
      systemId: "s1",
      environmentId: null,
      intervalSeconds: 30,
    });
    const foreign = "some-other-plugin:job:42";
    const plan = planReconcile({
      desired: [a],
      actualJobIds: new Set([a.jobId, foreign]),
      actualIntervalsById: new Map([[a.jobId, 30]]),
      inScope: () => true,
    });
    expect(plan.toCancel).toEqual([]);
  });

  it("does NOT cancel orphans on a system-scoped reconcile (add/update only)", () => {
    const a = desiredJob({
      configId: "c1",
      systemId: "s1",
      environmentId: "prod",
      intervalSeconds: 30,
    });
    const orphan = encodeHealthCheckJobId({
      configId: "c9",
      systemId: "s9",
      environmentId: "staging",
    });
    const plan = planReconcile({
      desired: [a],
      actualJobIds: new Set([orphan]),
      actualIntervalsById: new Map(),
      inScope: () => false,
    });
    expect(plan.toSchedule).toEqual([a]);
    expect(plan.toCancel).toEqual([]);
  });
});

// ─── Integration: reconcileHealthCheckJobs against in-memory mocks ──────────

interface FakeQueue {
  scheduled: Array<{ payload: HealthCheckJobPayload; intervalSeconds: number }>;
  cancelled: string[];
  recurring: Map<string, number>;
}

function makeQueueManager(existing: Map<string, number> = new Map()) {
  const state: FakeQueue = {
    scheduled: [],
    cancelled: [],
    recurring: existing,
  };
  const queue = {
    scheduleRecurring: mock(
      async ({
        data: payload,
        options: opts,
      }: {
        data: HealthCheckJobPayload;
        options: { jobId: string; intervalSeconds: number };
      }) => {
        state.scheduled.push({
          payload,
          intervalSeconds: opts.intervalSeconds,
        });
        state.recurring.set(opts.jobId, opts.intervalSeconds);
        return opts.jobId;
      },
    ),
    cancelRecurring: mock(async ({ jobId }: { jobId: string }) => {
      state.cancelled.push(jobId);
      state.recurring.delete(jobId);
    }),
    listRecurringJobs: mock(async () => [...state.recurring.keys()]),
    getRecurringJobDetails: mock(async ({ jobId }: { jobId: string }) => {
      const intervalSeconds = state.recurring.get(jobId);
      return intervalSeconds === undefined
        ? undefined
        : { intervalSeconds };
    }),
  };
  const queueManager = {
    getQueue: () => queue,
  } as unknown as Parameters<typeof reconcileHealthCheckJobs>[0]["queueManager"];
  return { queueManager, state };
}

/**
 * Mock db whose two select() calls return, in order: (1) the assignment
 * join rows, (2) the last-run-per-slice rows. Mirrors the query order in
 * `reconcileHealthCheckJobs`.
 */
function makeDb(props: {
  checks: Array<{
    systemId: string;
    configId: string;
    /** Defaults to a pull strategy. */
    strategyId?: string;
    interval: number;
    environmentIds: string[] | null;
    enabled?: boolean;
    paused?: boolean;
    includeLocal?: boolean;
    satelliteIds?: string[] | null;
    satelliteEnvironmentIds?: Record<string, string[] | null> | null;
  }>;
  lastRuns?: Array<{
    systemId: string;
    configurationId: string;
    environmentId: string | null;
    maxTimestamp: Date | null;
  }>;
}) {
  // The newest run of each slice is a raw query (`run-reads.ts`, tested against
  // real Postgres): stubbed here with one slice per given row.
  spyOn(runReads, "readRunSlices").mockImplementation(async () =>
    (props.lastRuns ?? []).flatMap(({ maxTimestamp, ...slice }) =>
      maxTimestamp
        ? [{ ...slice, sourceId: null, newestAt: maxTimestamp, lastHealthyAt: null }]
        : [],
    ),
  );
  let call = 0;
  const db = {
    select: mock(() => {
      call++;
      if (call === 1) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () =>
                Promise.resolve(
                  props.checks.map((check) => ({
                    strategyId: "http",
                    enabled: true,
                    paused: false,
                    includeLocal: true,
                    satelliteIds: null,
                    satelliteEnvironmentIds: null,
                    ...check,
                  })),
                ),
            }),
          }),
        };
      }
      throw new Error("unexpected select");
    }),
  };
  return db as unknown as Parameters<typeof reconcileHealthCheckJobs>[0]["db"];
}

function makeCatalogClient(
  membershipBySystem: Record<
    string,
    Array<{ id: string; name: string; metadata: Record<string, unknown> | null }>
  >,
) {
  return {
    listEnvironments: async () =>
      Object.entries(membershipBySystem).flatMap(([systemId, environments]) =>
        environments.map((environment) => ({
          ...environment,
          description: null,
          isDefault: false,
          systemIds: [systemId],
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
      ),
  } as unknown as Parameters<
    typeof reconcileHealthCheckJobs
  >[0]["catalogClient"];
}

/** Strategy "push" is push-driven; everything else is a pull strategy. */
const registry = {
  getStrategy: (id: string) =>
    id === "push" ? { capabilities: { execution: "push" } } : { capabilities: {} },
  getStrategies: () => [],
  getStrategiesWithMeta: () => [],
} as unknown as Parameters<typeof reconcileHealthCheckJobs>[0]["registry"];

const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Parameters<typeof reconcileHealthCheckJobs>[0]["logger"];

describe("reconcileHealthCheckJobs (integration)", () => {
  it("schedules one job per effective environment for a full reconcile", async () => {
    const { queueManager, state } = makeQueueManager();
    const db = makeDb({
      checks: [
        {
          systemId: "s1",
          configId: "c1",
          interval: 30,
          environmentIds: null,
        },
      ],
    });
    const catalogClient = makeCatalogClient({
      s1: [
        { id: "prod", name: "Production", metadata: {} },
        { id: "staging", name: "Staging", metadata: {} },
      ],
    });

    await reconcileHealthCheckJobs({
      db,
      queueManager,
      catalogClient,
      logger: silentLogger,
      registry,
      now: 1_000_000,
    });

    expect(state.scheduled).toHaveLength(2);
    const envs = state.scheduled.map((s) => s.payload.environmentId).sort();
    expect(envs).toEqual(["prod", "staging"]);
    expect(state.cancelled).toEqual([]);
  });

  it("schedules a single env-less job when the system has no environments", async () => {
    const { queueManager, state } = makeQueueManager();
    const db = makeDb({
      checks: [
        { systemId: "s1", configId: "c1", interval: 30, environmentIds: null },
      ],
    });
    const catalogClient = makeCatalogClient({ s1: [] });

    await reconcileHealthCheckJobs({
      db,
      queueManager,
      catalogClient,
      logger: silentLogger,
      registry,
      now: 1_000_000,
    });

    expect(state.scheduled).toHaveLength(1);
    expect(state.scheduled[0]?.payload.environmentId).toBeNull();
  });

  it("cancels an orphaned health-check job that is no longer desired", async () => {
    const orphan = encodeHealthCheckJobId({
      configId: "old",
      systemId: "gone",
      environmentId: "prod",
    });
    const { queueManager, state } = makeQueueManager(
      new Map([[orphan, 30]]),
    );
    const db = makeDb({
      checks: [
        { systemId: "s1", configId: "c1", interval: 30, environmentIds: [] },
      ],
    });
    const catalogClient = makeCatalogClient({ s1: [] });

    await reconcileHealthCheckJobs({
      db,
      queueManager,
      catalogClient,
      logger: silentLogger,
      registry,
      now: 1_000_000,
    });

    expect(state.cancelled).toEqual([orphan]);
    // The env-less desired job was scheduled.
    expect(state.scheduled).toHaveLength(1);
  });

  it("takes the health:reconcile advisory lock for a full reconcile", async () => {
    const { queueManager } = makeQueueManager();
    const db = makeDb({ checks: [] });
    const catalogClient = makeCatalogClient({});
    const withXactLock = mock(
      async ({ fn }: { key: string; fn: () => Promise<void> }) => {
        await fn();
      },
    );
    const advisoryLock = {
      withXactLock,
    } as unknown as Parameters<
      typeof reconcileHealthCheckJobs
    >[0]["advisoryLock"];

    await reconcileHealthCheckJobs({
      db,
      queueManager,
      catalogClient,
      logger: silentLogger,
      registry,
      advisoryLock,
      now: 1_000_000,
    });

    expect(withXactLock).toHaveBeenCalledTimes(1);
    expect(withXactLock.mock.calls[0]![0]!.key).toBe("health:reconcile");
  });

  it("leaves another system's orphans alone on a system-scoped reconcile", async () => {
    const orphan = encodeHealthCheckJobId({
      configId: "old",
      systemId: "gone",
      environmentId: "prod",
    });
    const { queueManager, state } = makeQueueManager(
      new Map([[orphan, 30]]),
    );
    const db = makeDb({
      checks: [
        {
          systemId: "s1",
          configId: "c1",
          interval: 30,
          environmentIds: null,
        },
      ],
    });
    const catalogClient = makeCatalogClient({
      s1: [{ id: "prod", name: "Production", metadata: {} }],
    });

    await reconcileHealthCheckJobs({
      db,
      queueManager,
      catalogClient,
      logger: silentLogger,
      registry,
      systemIds: ["s1"],
      now: 1_000_000,
    });

    // The system's prod job is scheduled; the foreign orphan is left intact.
    expect(state.scheduled).toHaveLength(1);
    expect(state.scheduled[0]?.payload.environmentId).toBe("prod");
    expect(state.cancelled).toEqual([]);
  });

  it("never schedules a push check, and cancels its stale recurring job", async () => {
    const stale = encodeHealthCheckJobId({
      configId: "p1",
      systemId: "s1",
      environmentId: null,
    });
    const { queueManager, state } = makeQueueManager(new Map([[stale, 30]]));
    const db = makeDb({
      checks: [
        { systemId: "s1", configId: "p1", strategyId: "push", interval: 30, environmentIds: null },
        { systemId: "s1", configId: "c1", strategyId: "http", interval: 30, environmentIds: null },
      ],
    });
    const catalogClient = makeCatalogClient({ s1: [] });

    await reconcileHealthCheckJobs({
      db,
      queueManager,
      catalogClient,
      logger: silentLogger,
      registry,
      now: 1_000_000,
    });

    // Only the pull check is scheduled; the push check's old job is an orphan.
    expect(state.scheduled.map((s) => s.payload.configId)).toEqual(["c1"]);
    expect(state.cancelled).toEqual([stale]);
  });
});

describe("computeStartDelay", () => {
  const NOW = 1_000_000_000;
  const jitterKey = "healthcheck:c1:s1";
  const delayFor = (secondsAgo: number | undefined) =>
    computeStartDelay({
      intervalSeconds: 60,
      lastRun: secondsAgo === undefined ? undefined : new Date(NOW - secondsAgo * 1000),
      jitterKey,
      now: NOW,
    }) - computeScheduleJitterSeconds({ key: jitterKey, intervalSeconds: 60 });

  it("waits out the rest of the interval, or not at all", () => {
    expect(delayFor(undefined)).toBe(0);
    expect(delayFor(20)).toBe(40);
    expect(delayFor(60)).toBe(0);
    expect(delayFor(600)).toBe(0);
  });

  it("never waits longer than the interval for a last run in the future", () => {
    expect(delayFor(-3600)).toBe(60);
  });
});

describe("reconcile after a change", () => {
  const PROD = { id: "prod", name: "Production", metadata: {} };
  const jobId = (environmentId: string | null, systemId = "s1") =>
    encodeHealthCheckJobId({ configId: "c1", systemId, environmentId });
  const check = { systemId: "s1", configId: "c1", interval: 30, environmentIds: null };

  function setup({
    checks,
    membership = { s1: [PROD] },
    jobs = [],
    openProblems = [],
    lastRuns,
  }: {
    checks: Parameters<typeof makeDb>[0]["checks"];
    membership?: Parameters<typeof makeCatalogClient>[0];
    jobs?: string[];
    openProblems?: { environmentId: string | null; systemId?: string }[];
    lastRuns?: Parameters<typeof makeDb>[0]["lastRuns"];
  }) {
    const { queueManager, state } = makeQueueManager(new Map(jobs.map((id) => [id, 30])));
    const closed: { environmentId: string | null; systemId: string; reason: string }[] = [];
    setHealthProblemHandle({
      listActiveKeys: async () =>
        openProblems.map(({ environmentId, systemId = "s1" }) => ({
          configurationId: "c1",
          systemId,
          environmentId,
        })),
      closeActive: async ({
        key,
        reason,
      }: {
        key: { environmentId: string | null; systemId: string };
        reason: string;
      }) => {
        closed.push({ environmentId: key.environmentId, systemId: key.systemId, reason });
        return true;
      },
    } as unknown as Parameters<typeof setHealthProblemHandle>[0]);
    return {
      state,
      closed,
      deps: {
        db: makeDb({ checks, ...(lastRuns ? { lastRuns } : {}) }),
        queueManager,
        catalogClient: makeCatalogClient(membership),
        logger: silentLogger,
        registry,
        now: 1_000_000,
      },
    };
  }

  afterEach(() => setHealthProblemHandle(undefined));

  it("removes the system's jobs and closes its problems when a check is turned off", async () => {
    const { deps, state, closed } = setup({
      checks: [{ ...check, enabled: false }],
      jobs: [jobId("prod"), jobId("prod", "s2")],
      openProblems: [{ environmentId: "prod" }, { environmentId: "prod", systemId: "s2" }],
    });
    await reconcileHealthCheckJobs({ ...deps, systemIds: ["s1"] });
    expect(state.cancelled).toEqual([jobId("prod")]);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ systemId: "s1", reason: expect.stringContaining("turned off") });
  });

  it("closes the problems of a removed check", async () => {
    const { deps, state, closed } = setup({
      checks: [],
      jobs: [jobId("prod")],
      openProblems: [{ environmentId: "prod" }],
    });
    await reconcileHealthCheckJobs({ ...deps, systemIds: ["s1"] });
    expect(state.cancelled).toEqual([jobId("prod")]);
    expect(closed[0]?.reason).toContain("removed");
  });

  it("keeps a paused check's jobs and closes its problems", async () => {
    const { deps, state, closed } = setup({
      checks: [{ ...check, paused: true }],
      jobs: [jobId("prod")],
      openProblems: [{ environmentId: "prod" }],
    });
    await reconcileHealthCheckJobs(deps);
    expect(state.cancelled).toEqual([]);
    expect(closed[0]?.reason).toContain("paused");
  });

  it("closes only the slices that stopped when the environments change", async () => {
    const { deps, closed } = setup({
      checks: [check],
      openProblems: [{ environmentId: "prod" }, { environmentId: "gone" }, { environmentId: null }],
    });
    await reconcileHealthCheckJobs(deps);
    expect(closed.map((entry) => entry.environmentId)).toEqual(["gone", null]);
  });

  it("keeps the problems of a push check and of a satellite's env-less run", async () => {
    const push = setup({
      checks: [{ ...check, strategyId: "push" }],
      openProblems: [{ environmentId: "prod" }],
    });
    await reconcileHealthCheckJobs(push.deps);
    expect(push.state.scheduled).toEqual([]);
    expect(push.closed).toEqual([]);

    const satellite = setup({
      checks: [{ ...check, satelliteIds: ["sat-1"], satelliteEnvironmentIds: { "sat-1": [] } }],
      openProblems: [{ environmentId: null }],
    });
    await reconcileHealthCheckJobs(satellite.deps);
    expect(satellite.closed).toEqual([]);
  });

  it("closes the problem of an environment that no location runs anymore", async () => {
    const STAGING = { id: "staging", name: "Staging", metadata: {} };
    const closedFor = async (locations: Partial<Parameters<typeof makeDb>[0]["checks"][number]>) => {
      const { deps, closed } = setup({
        checks: [{ ...check, ...locations }],
        membership: { s1: [PROD, STAGING] },
        openProblems: [
          { environmentId: "prod" },
          { environmentId: "staging" },
          { environmentId: null },
        ],
      });
      await closeUnwatchedHealthCheckProblems({ ...deps, systemIds: ["s1"] });
      return closed.map((entry) => entry.environmentId);
    };
    const narrowed = { satelliteIds: ["sat-1"], satelliteEnvironmentIds: { "sat-1": ["prod"] } };

    expect(await closedFor({ ...narrowed, includeLocal: false })).toEqual(["staging", null]);
    // The core, or a second satellite, still runs staging.
    expect(await closedFor({ ...narrowed, includeLocal: true })).toEqual([null]);
    expect(
      await closedFor({ ...narrowed, includeLocal: false, satelliteIds: ["sat-1", "sat-2"] }),
    ).toEqual([null]);
    // What is left of a satellite that is not assigned anymore counts for nothing.
    expect(
      await closedFor({ satelliteIds: ["sat-1"], satelliteEnvironmentIds: { "sat-old": [] } }),
    ).toEqual([null]);
  });

  it("runs nothing when every selected environment is gone, not an env-less check", async () => {
    const { deps, state, closed } = setup({
      checks: [{ ...check, environmentIds: ["gone"] }],
      jobs: [jobId("gone"), jobId(null)],
      openProblems: [{ environmentId: "gone" }],
    });
    await reconcileHealthCheckJobs(deps);
    expect(state.scheduled).toEqual([]);
    expect(state.cancelled.toSorted()).toEqual([jobId("gone"), jobId(null)].toSorted());
    expect(closed).toHaveLength(1);
  });

  it("changes nothing when the environments cannot be read", async () => {
    const { deps, state, closed } = setup({
      checks: [check],
      jobs: [jobId("prod")],
      openProblems: [{ environmentId: "prod" }],
    });
    const catalogClient = {
      listEnvironments: async () => {
        throw new Error("catalog down");
      },
    };
    await expect(reconcileHealthCheckJobs({ ...deps, catalogClient })).rejects.toThrow("catalog down");
    expect(state.scheduled).toEqual([]);
    expect(state.cancelled).toEqual([]);
    expect(closed).toEqual([]);

    // After a saved change the failure is only logged: the periodic run catches up.
    await reconcileAfterChange({ ...deps, catalogClient, systemIds: ["s1"] });
    expect(state.cancelled).toEqual([]);
  });

  it("recreates the jobs of a queue that lost its data", async () => {
    const { deps, state } = setup({ checks: [check], jobs: [] });
    const job = createReconcileJob({
      ...deps,
      advisoryLock: {
        withXactLock: async ({ fn }: { fn: () => Promise<void> }) => fn(),
      } as unknown as Parameters<typeof createReconcileJob>[0]["advisoryLock"],
    });
    expect(job.intervalSeconds).toBeLessThanOrEqual(300);
    await job.run({ logger: silentLogger } as Parameters<typeof job.run>[0]);
    expect([...state.recurring.keys()]).toEqual([jobId("prod")]);
  });

  it("reads the last runs only when a job is (re)scheduled", async () => {
    const { deps, state } = setup({ checks: [check], jobs: [jobId("prod")] });
    await reconcileHealthCheckJobs(deps);
    expect(state.scheduled).toEqual([]);
    expect(deps.db.select).toHaveBeenCalledTimes(1);
  });

  it("closes the problems of a paused check without touching the queue", async () => {
    const { deps, closed } = setup({
      checks: [{ ...check, paused: true }],
      openProblems: [{ environmentId: "prod" }],
    });
    await closeUnwatchedHealthCheckProblems({ ...deps, systemIds: ["s1"] });
    expect(closed).toHaveLength(1);
  });
});
