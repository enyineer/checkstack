import { describe, it, expect } from "bun:test";
import {
  evaluateSlowCheckAdmission,
  slowCheckLaneKey,
  type LaneSlot,
} from "./slow-check-admission";
import { SuspectLane } from "./suspect-lane";
import { createHeavyLanes, type SlowCheckRuntime } from "./slow-check-config";
import type { RecentRun } from "./slow-check-classifier";

function runtime(overrides: Partial<SlowCheckRuntime> = {}): SlowCheckRuntime {
  return {
    lane: new SuspectLane(1),
    heavyLane: createHeavyLanes({ capacity: 1 }),
    recentRunsLimit: 20,
    classifierParams: {
      consecutiveFailures: 3,
      slowFraction: 0.8,
      recoveryProbeEvery: 5,
    },
    safetyFactor: 1.5,
    absoluteFloorMs: 1000,
    ...overrides,
  };
}

const TIMEOUT = 10_000;

/** A slow transport failure (held its slot ~the full timeout). */
function slowFail(): RecentRun {
  return {
    environmentId: null,
    status: "unhealthy",
    latencyMs: TIMEOUT, // >= slowFraction * timeout
    timestamp: new Date(),
  };
}

/** A healthy run with a given latency. */
function healthy(latencyMs: number): RecentRun {
  return { environmentId: null, status: "healthy", latencyMs, timestamp: new Date() };
}

describe("slowCheckLaneKey", () => {
  it("keys on (config, system, env) with ENV_LESS_KEY for null", () => {
    expect(
      slowCheckLaneKey({ configId: "c", systemId: "s", environmentId: null }),
    ).toBe("c:s:_");
    expect(
      slowCheckLaneKey({ configId: "c", systemId: "s", environmentId: "prod" }),
    ).toBe("c:s:prod");
  });
});

describe("evaluateSlowCheckAdmission", () => {
  it("runs a NON-suspect slice at the full timeout with no lane involvement", () => {
    const rt = runtime();
    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: [healthy(50), healthy(60)],
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: TIMEOUT,
    });
    expect(decision).toEqual({ kind: "run", effectiveTimeoutMs: TIMEOUT });
    // No slot was taken.
    expect(rt.lane.active).toBe(0);
  });

  it("admits a suspect slice and shrinks the timeout toward its healthy baseline", () => {
    const rt = runtime();
    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      // 3 leading slow failures ⇒ suspect; one healthy sample gives a baseline.
      recentRuns: [slowFail(), slowFail(), slowFail(), healthy(200)],
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: TIMEOUT,
    });
    expect(decision.kind).toBe("run");
    if (decision.kind !== "run") return;
    // adaptiveTimeout: max(floor 1000, 200 * 1.5) = 1000, and < configured.
    expect(decision.effectiveTimeoutMs).toBe(1000);
    expect(decision.slot?.key).toBe("c:s:_");
    expect(rt.lane.active).toBe(1);
  });

  it("keeps the full timeout on a recovery-probe suspect run", () => {
    const rt = runtime();
    // 5 leading slow failures ⇒ suspect AND a recovery probe (every 5th).
    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: [
        slowFail(),
        slowFail(),
        slowFail(),
        slowFail(),
        slowFail(),
        healthy(200),
      ],
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: TIMEOUT,
    });
    expect(decision.kind).toBe("run");
    if (decision.kind !== "run") return;
    // Recovery probe re-measures at the FULL configured timeout.
    expect(decision.effectiveTimeoutMs).toBe(TIMEOUT);
    expect(decision.slot?.key).toBe("c:s:_");
  });

  it("DEFERS a suspect slice when the lane is full (lane_full)", () => {
    const rt = runtime({ lane: new SuspectLane(1) });
    // Fill the single slot with a different slice.
    rt.lane.tryAdmit("other:slice:_");

    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: [slowFail(), slowFail(), slowFail()],
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: TIMEOUT,
    });
    expect(decision).toEqual({ kind: "defer", reason: "lane_full" });
  });

  it("DEFERS a suspect slice already in flight (in_flight, single-flight)", () => {
    const rt = runtime({ lane: new SuspectLane(4) });
    // Same slice already holds a slot (a prior tick still running).
    rt.lane.tryAdmit("c:s:_");

    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: [slowFail(), slowFail(), slowFail()],
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: TIMEOUT,
    });
    expect(decision).toEqual({ kind: "defer", reason: "in_flight" });
  });

  it("classifies per-env: one env suspect, a sibling env healthy in the same runtime", () => {
    const rt = runtime({ lane: new SuspectLane(2) });
    const prodFail = (): RecentRun => ({
      environmentId: "prod",
      status: "unhealthy",
      latencyMs: TIMEOUT,
      timestamp: new Date(),
    });
    const runs: RecentRun[] = [
      prodFail(),
      prodFail(),
      prodFail(),
      { environmentId: "staging", status: "healthy", latencyMs: 40, timestamp: new Date() },
    ];

    const prod = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: runs,
      configId: "c",
      systemId: "s",
      environmentId: "prod",
      executionTimeoutMs: TIMEOUT,
    });
    const staging = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: runs,
      configId: "c",
      systemId: "s",
      environmentId: "staging",
      executionTimeoutMs: TIMEOUT,
    });

    // prod is suspect (admitted, shrunk); staging runs at full timeout, no slot.
    expect(prod.kind).toBe("run");
    if (prod.kind === "run") expect(prod.slot?.key).toBe("c:s:prod");
    expect(staging).toEqual({ kind: "run", effectiveTimeoutMs: TIMEOUT });
    // Only the suspect env took a slot.
    expect(rt.lane.active).toBe(1);
  });
});

describe("evaluateSlowCheckAdmission: a shortened probe that ran into its timeout", () => {
  /** What the executor stores for one run against a target that never answers. */
  function hang({ history, rt }: { history: RecentRun[]; rt: SlowCheckRuntime }) {
    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: history.slice(0, rt.recentRunsLimit),
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: 30_000,
    });
    if (decision.kind !== "run") throw new Error("expected a run");
    decision.slot?.lane.release(decision.slot.key);
    const run: RecentRun = {
      environmentId: null,
      status: "unhealthy",
      latencyMs: decision.effectiveTimeoutMs,
      timestamp: new Date(),
      ...(decision.effectiveTimeoutMs < 30_000
        ? { shortenedTimeoutMs: decision.effectiveTimeoutMs }
        : {}),
    };
    return { run, inLane: decision.slot !== undefined };
  }

  it("stays in the lane, with a full-timeout recovery probe every 5th run", () => {
    const rt = runtime();
    let history: RecentRun[] = Array.from({ length: 17 }, () => healthy(100));
    const seen: string[] = [];
    for (let tick = 0; tick < 12; tick++) {
      const { run, inLane } = hang({ history, rt });
      history = [run, ...history];
      seen.push(`${inLane ? "lane" : "free"} ${run.latencyMs}`);
    }
    expect(seen).toEqual([
      "free 30000",
      "free 30000",
      "free 30000",
      "lane 1000",
      "lane 1000",
      "lane 30000",
      "lane 1000",
      "lane 1000",
      "lane 1000",
      "lane 1000",
      "lane 30000",
      "lane 1000",
    ]);
  });

  it("leaves the lane once a shortened probe fails fast", () => {
    const rt = runtime();
    const fast: RecentRun = { ...slowFail(), latencyMs: 20, shortenedTimeoutMs: 1000 };
    const decision = evaluateSlowCheckAdmission({
      runtime: rt,
      recentRuns: [fast, slowFail(), slowFail(), slowFail()],
      configId: "c",
      systemId: "s",
      environmentId: null,
      executionTimeoutMs: TIMEOUT,
    });
    expect(decision).toEqual({ kind: "run", effectiveTimeoutMs: TIMEOUT });
  });
});

describe("evaluateSlowCheckAdmission: heavy strategies (a browser)", () => {
  const base = { configId: "c", systemId: "s", environmentId: null, executionTimeoutMs: TIMEOUT };
  const heavy = { strategyId: "browser" };

  it("a healthy light check never touches a lane", () => {
    const rt = runtime();
    expect(
      evaluateSlowCheckAdmission({ runtime: rt, recentRuns: [healthy(100)], ...base }),
    ).toEqual({ kind: "run", effectiveTimeoutMs: TIMEOUT });
    expect(rt.lane.active).toBe(0);
  });

  it("every run of a heavy check takes a slot of its own lane at the FULL timeout", () => {
    const rt = runtime();
    expect(
      evaluateSlowCheckAdmission({ runtime: rt, recentRuns: [healthy(100)], heavy, ...base }),
    ).toMatchObject({ kind: "run", slot: { key: "c:s:_" }, effectiveTimeoutMs: TIMEOUT });
    expect(rt.heavyLane(heavy).active).toBe(1);
    // Hanging checks of other strategies and browsers do not compete.
    expect(rt.lane.active).toBe(0);
  });

  it("a second run of the same heavy slice is dropped while the first is in flight", () => {
    const rt = runtime();
    evaluateSlowCheckAdmission({ runtime: rt, recentRuns: [], heavy, ...base });
    expect(
      evaluateSlowCheckAdmission({ runtime: rt, recentRuns: [], heavy, ...base }),
    ).toEqual({ kind: "defer", reason: "in_flight" });
  });

  it("gives a deferred run its turn with the slot already taken", () => {
    const rt = runtime();
    const first = evaluateSlowCheckAdmission({ runtime: rt, recentRuns: [], heavy, ...base, configId: "a" });
    const turns: LaneSlot[] = [];
    expect(
      evaluateSlowCheckAdmission({
        runtime: rt,
        recentRuns: [],
        heavy,
        ...base,
        configId: "b",
        onTurn: (slot) => turns.push(slot),
      }),
    ).toEqual({ kind: "defer", reason: "lane_full" });
    if (first.kind !== "run" || !first.slot) throw new Error("expected a slot");
    first.slot.lane.release(first.slot.key);
    expect(turns.map((slot) => slot.key)).toEqual(["b:s:_"]);
    expect(
      evaluateSlowCheckAdmission({
        runtime: rt,
        recentRuns: [],
        heavy,
        ...base,
        configId: "b",
        heldSlot: turns[0]!,
      }),
    ).toMatchObject({ kind: "run", slot: { key: "b:s:_" } });
    expect(rt.heavyLane(heavy).active).toBe(1);
  });

  it("lets no more in than the strategy can run at once", () => {
    const lanes = createHeavyLanes({ capacity: 3 });
    const lane = lanes({ strategyId: "browser", maxConcurrent: 2 });
    expect([lane.tryAdmit("a"), lane.tryAdmit("b"), lane.tryAdmit("c")].map((r) => r.admitted)).toEqual([
      true,
      true,
      false,
    ]);
    expect(lanes({ strategyId: "browser", maxConcurrent: 2 })).toBe(lane);
    expect(lanes({ strategyId: "other" })).not.toBe(lane);
  });
});

/**
 * One pod over an hour of one-minute ticks, in simulated time: every slice keeps
 * its phase, as recurring jobs do.
 */
describe("no slice starves", () => {
  function simulate({
    slices,
    ticks = 60,
  }: {
    slices: { id: string; heavy: boolean; runSeconds: number; phaseSeconds: number }[];
    ticks?: number;
  }) {
    const rt = runtime({
      lane: new SuspectLane(3),
      heavyLane: createHeavyLanes({ capacity: 3 }),
    });
    const runs = new Map(slices.map(({ id }) => [id, 0]));
    const events: { at: number; act: () => void }[] = [];
    let now = 0;
    for (const slice of slices) {
      const start = (heldSlot?: LaneSlot) => {
        const decision = evaluateSlowCheckAdmission({
          runtime: rt,
          recentRuns: slice.heavy ? [] : [slowFail(), slowFail(), slowFail()],
          configId: slice.id,
          systemId: "s",
          environmentId: null,
          executionTimeoutMs: TIMEOUT,
          ...(slice.heavy ? { heavy: { strategyId: "browser", maxConcurrent: 2 } } : {}),
          ...(heldSlot ? { heldSlot } : {}),
          onTurn: start,
        });
        if (decision.kind !== "run") return;
        runs.set(slice.id, runs.get(slice.id)! + 1);
        const { slot } = decision;
        if (slot) events.push({ at: now + slice.runSeconds, act: () => slot.lane.release(slot.key) });
      };
      for (let tick = 0; tick < ticks; tick++) {
        events.push({ at: tick * 60 + slice.phaseSeconds, act: () => start() });
      }
    }
    while (events.length > 0) {
      events.sort((a, b) => a.at - b.at);
      const event = events.shift()!;
      now = event.at;
      event.act();
    }
    return runs;
  }

  it("5 healthy browser checks run on every tick, next to 20 hanging checks", () => {
    const runs = simulate({
      slices: [
        ...Array.from({ length: 5 }, (_, index) => ({
          id: `browser-${index}`,
          heavy: true,
          runSeconds: 8,
          phaseSeconds: index,
        })),
        ...Array.from({ length: 20 }, (_, index) => ({
          id: `hanging-${index}`,
          heavy: false,
          runSeconds: 30,
          phaseSeconds: index,
        })),
      ],
    });
    for (const [id, count] of runs) {
      // 20 hanging checks need 200 s of the lane's 60 s a minute: each gets its
      // fair share of about every 4th tick instead of never.
      expect(count).toBeGreaterThanOrEqual(id.startsWith("browser") ? 60 : 15);
    }
  });
});
