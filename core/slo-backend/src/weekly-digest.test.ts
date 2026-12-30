import { describe, test, expect } from "bun:test";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Logger, Hook } from "@checkstack/common";
import type { SloObjective, SloStatus, SloStreak } from "@checkstack/slo-common";
import { runWeeklyDigest } from "./weekly-digest";
import { sloHooks } from "@checkstack/slo-common";
import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";

/** The hook's payload shape, derived from the `Hook<T>` it carries. */
type DigestPayload =
  typeof sloHooks.weeklyDigestGenerated extends Hook<infer T> ? T : never;

const noopLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

function objective(
  over: Partial<SloObjective> & { id: string },
): SloObjective {
  return {
    id: over.id,
    systemId: over.systemId ?? `sys-${over.id}`,
    healthCheckConfigurationId: null,
    target: over.target ?? 99.9,
    windowDays: over.windowDays ?? 30,
    dependencyExclusion: over.dependencyExclusion ?? "self-only",
    excludedDependencyIds: over.excludedDependencyIds,
    excludeMaintenanceWindows: over.excludeMaintenanceWindows ?? false,
    burnRateThresholds: {
      warningPercent: 50,
      criticalPercent: 80,
      fastBurnMultiplier: 5,
    },
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function status(over: Partial<SloStatus> & { systemId: string }): SloStatus {
  return {
    objectiveId: over.objectiveId ?? "obj",
    systemId: over.systemId,
    target: over.target ?? 99.9,
    windowDays: over.windowDays ?? 30,
    healthCheckConfigurationId: null,
    healthCheckConfigurationName: null,
    currentAvailability:
      "currentAvailability" in over ? over.currentAvailability! : 100,
    strictAvailability: 100,
    errorBudgetTotalMinutes: 43.2,
    errorBudgetConsumedMinutes: over.errorBudgetConsumedMinutes ?? 0,
    errorBudgetConsumedStrictMinutes: 0,
    errorBudgetRemainingMinutes: 43.2,
    errorBudgetRemainingPercent: over.errorBudgetRemainingPercent ?? 100,
    burnRate: 0,
    dependencyExclusion: "self-only",
    isBreaching: over.isBreaching ?? false,
    hasOpenDowntime: over.hasOpenDowntime ?? false,
    attribution: [],
  };
}

function streak(over: { objectiveId: string; currentStreak: number }): SloStreak {
  return {
    objectiveId: over.objectiveId,
    systemId: "sys",
    currentStreak: over.currentStreak,
    bestStreak: over.currentStreak,
    streakStart: null,
    bestStreakEnd: null,
  };
}

function makeDeps(args: {
  objectives: SloObjective[];
  statusFor: (objectiveId: string) => SloStatus;
  streaks?: SloStreak[];
}): {
  deps: {
    service: SloService;
    engine: SloEngine;
    logger: Logger;
    emitHook: EmitHookFn;
    resolveSystemNames: () => Promise<Map<string, string>>;
  };
  emitted: DigestPayload[];
} {
  const emitted: DigestPayload[] = [];
  const emitHook: EmitHookFn = async ({ hook, payload }) => {
    if (hook === (sloHooks.weeklyDigestGenerated as Hook<unknown>)) {
      emitted.push(payload as DigestPayload);
    }
  };

  const service = {
    listObjectives: async () => args.objectives,
    getAllStreaks: async () => args.streaks ?? [],
  } as unknown as SloService;

  const engine = {
    computeStatus: async ({ objective: o }: { objective: SloObjective }) =>
      args.statusFor(o.id),
  } as unknown as SloEngine;

  const resolveSystemNames = async () =>
    new Map(["a", "b", "c", "d"].map((id) => [`sys-${id}`, `Name ${id}`]));

  return { deps: { service, engine, logger: noopLogger, emitHook, resolveSystemNames }, emitted };
}

describe("runWeeklyDigest", () => {
  test("skips entirely (no hook) when there are no objectives", async () => {
    const { deps, emitted } = makeDeps({
      objectives: [],
      statusFor: () => status({ systemId: "x" }),
    });
    await runWeeklyDigest(deps);
    expect(emitted).toEqual([]);
  });

  test("categorizes objectives into breaching / at-risk / healthy", async () => {
    const objectives = [
      objective({ id: "a" }),
      objective({ id: "b" }),
      objective({ id: "c" }),
      objective({ id: "d" }),
    ];
    const byId: Record<string, SloStatus> = {
      // breaching
      a: status({ systemId: "sys-a", isBreaching: true, errorBudgetRemainingPercent: 0 }),
      // at-risk: not breaching, budget <= 20
      b: status({ systemId: "sys-b", isBreaching: false, errorBudgetRemainingPercent: 20 }),
      // at-risk boundary just below
      c: status({ systemId: "sys-c", isBreaching: false, errorBudgetRemainingPercent: 5 }),
      // healthy: not breaching, budget > 20
      d: status({ systemId: "sys-d", isBreaching: false, errorBudgetRemainingPercent: 80 }),
    };
    const { deps, emitted } = makeDeps({
      objectives,
      statusFor: (id) => byId[id],
    });

    await runWeeklyDigest(deps);

    expect(emitted).toHaveLength(1);
    const p = emitted[0];
    expect(p.totalObjectives).toBe(4);
    expect(p.breachingCount).toBe(1);
    expect(p.atRiskCount).toBe(2);
    expect(p.healthyCount).toBe(1);
  });

  test("a breaching objective is never counted as at-risk even with low budget", async () => {
    const { deps, emitted } = makeDeps({
      objectives: [objective({ id: "a" })],
      statusFor: () =>
        status({ systemId: "sys-a", isBreaching: true, errorBudgetRemainingPercent: 10 }),
    });

    await runWeeklyDigest(deps);

    expect(emitted[0].breachingCount).toBe(1);
    expect(emitted[0].atRiskCount).toBe(0);
    expect(emitted[0].healthyCount).toBe(0);
  });

  test("top performers are the highest availability (desc), capped at 3, excluding null availability", async () => {
    const objectives = [
      objective({ id: "a" }),
      objective({ id: "b" }),
      objective({ id: "c" }),
      objective({ id: "d" }),
    ];
    const byId: Record<string, SloStatus> = {
      a: status({ systemId: "sys-a", currentAvailability: 90 }),
      b: status({ systemId: "sys-b", currentAvailability: 99.99 }),
      c: status({ systemId: "sys-c", currentAvailability: 95 }),
      // null availability is excluded from top performers entirely.
      d: status({ systemId: "sys-d", currentAvailability: null }),
    };
    const { deps, emitted } = makeDeps({
      objectives,
      statusFor: (id) => byId[id],
      streaks: [
        streak({ objectiveId: "b", currentStreak: 12 }),
        streak({ objectiveId: "c", currentStreak: 3 }),
      ],
    });

    await runWeeklyDigest(deps);

    const top = emitted[0].topPerformers;
    expect(top.map((t) => t.systemName)).toEqual(["Name b", "Name c", "Name a"]);
    // streak days are joined in from getAllStreaks (0 when no streak row).
    expect(top[0]).toEqual({ systemId: "sys-b", objectiveId: "b", systemName: "Name b", availability: 99.99, streakDays: 12 });
    expect(top[2].streakDays).toBe(0);
  });

  test("worst performers are the lowest budget remaining (asc), capped at 3", async () => {
    const objectives = [
      objective({ id: "a" }),
      objective({ id: "b" }),
      objective({ id: "c" }),
      objective({ id: "d" }),
    ];
    const byId: Record<string, SloStatus> = {
      a: status({ systemId: "sys-a", errorBudgetRemainingPercent: 80, currentAvailability: 99 }),
      b: status({ systemId: "sys-b", errorBudgetRemainingPercent: 5, currentAvailability: 98 }),
      c: status({ systemId: "sys-c", errorBudgetRemainingPercent: 40, currentAvailability: 99.5 }),
      d: status({ systemId: "sys-d", errorBudgetRemainingPercent: 0, currentAvailability: 95 }),
    };
    const { deps, emitted } = makeDeps({
      objectives,
      statusFor: (id) => byId[id],
    });

    await runWeeklyDigest(deps);

    const worst = emitted[0].worstPerformers;
    expect(worst.map((w) => w.systemName)).toEqual(["Name d", "Name b", "Name c"]);
    expect(worst[0]).toEqual({
      systemId: "sys-d",
      objectiveId: "d",
      systemName: "Name d",
      availability: 95,
      budgetRemainingPercent: 0,
    });
  });
});

describe("runWeeklyDigest delivery", () => {
  test("hands the emitted digest to deliver", async () => {
    const { deps, emitted } = makeDeps({
      objectives: [objective({ id: "a" })],
      statusFor: () => status({ systemId: "sys-a" }),
    });
    const delivered: DigestPayload[] = [];
    await runWeeklyDigest({
      ...deps,
      deliver: async (digest) => {
        delivered.push(digest);
      },
    });
    expect(delivered).toEqual(emitted);
  });

  test("a delivery failure never fails the job (the hook is already out)", async () => {
    const { deps, emitted } = makeDeps({
      objectives: [objective({ id: "a" })],
      statusFor: () => status({ systemId: "sys-a" }),
    });
    await runWeeklyDigest({
      ...deps,
      deliver: async () => {
        throw new Error("notification service down");
      },
    });
    expect(emitted).toHaveLength(1);
  });

  test("no objectives: nothing is delivered", async () => {
    const { deps } = makeDeps({
      objectives: [],
      statusFor: () => status({ systemId: "x" }),
    });
    let calls = 0;
    await runWeeklyDigest({
      ...deps,
      deliver: async () => {
        calls += 1;
      },
    });
    expect(calls).toBe(0);
  });
});
