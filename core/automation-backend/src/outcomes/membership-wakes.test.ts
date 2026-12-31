import { describe, expect, it } from "bun:test";
import type { DispatchJob } from "@checkstack/automation-common";
import type { DispatchDeps } from "../dispatch/types";
import { extractWakeRefs } from "../dispatch/wake-refs";
import { wakeOutcomeWaits } from "./membership";

/**
 * A membership change (a system joins a group) changes no entity, so the
 * entity-change wake path never sees it. `wakeOutcomeWaits` must wake the
 * waits an OUTCOME condition registers (the outcome kind's wildcard).
 */
function harness(locksByRef: Record<string, Array<{ id: string; runId: string }>>) {
  const enqueued: Array<{ job: DispatchJob; jobId?: string }> = [];
  const asked: string[] = [];
  const deps = {
    queueManager: {
      getQueue: () => ({
        enqueue: async ({
          data: job,
          options: opts,
        }: {
          data: DispatchJob;
          options?: { jobId?: string };
        }) => {
          enqueued.push({ job, jobId: opts?.jobId });
        },
      }),
    },
    runStore: {
      findWaitLocksByWakeRef: async (ref: string) => {
        asked.push(ref);
        return locksByRef[ref] ?? [];
      },
    },
  } as unknown as DispatchDeps;
  return { deps, enqueued, asked };
}

describe("wakeOutcomeWaits", () => {
  it("indexes an outcome-condition wait under the kind wildcard it wakes", () => {
    const { refs } = extractWakeRefs(
      {
        outcome: {
          id: "healthcheck.system_becomes_unhealthy",
          target: { groups: ["g1"] },
        },
      },
      { outcomeEntityKind: () => "health" },
    );
    expect(refs).toEqual([{ kind: "health", id: "*" }]);
  });

  it("enqueues one wake per wait of every outcome entity kind, once each", async () => {
    const h = harness({
      "health:*": [
        { id: "w1", runId: "r1" },
        { id: "w2", runId: "r2" },
      ],
      "maintenance:*": [{ id: "w2", runId: "r2" }],
    });
    const jobs = await wakeOutcomeWaits({
      deps: h.deps,
      change: { dimension: "groups", ids: ["g1"], occurredAt: "2026-01-01T00:00:00.000Z" },
      conditionEntityKinds: ["health", "maintenance", "health"],
    });
    expect(h.asked).toEqual(["health:*", "maintenance:*"]);
    expect(jobs.map((j) => (j.reason === "wake" ? j.waitLockId : ""))).toEqual(["w1", "w2"]);
    expect(h.enqueued.map((e) => e.jobId)).toEqual([
      "wake:w1:membership:groups:2026-01-01T00:00:00.000Z",
      "wake:w2:membership:groups:2026-01-01T00:00:00.000Z",
    ]);
    const first = jobs[0];
    expect(first?.reason === "wake" && first.ref).toBe("health:*");
    expect(first?.changed).toMatchObject({ kind: "health", id: "*", prev: null, next: null });
  });

  it("does nothing without condition outcomes", async () => {
    const h = harness({});
    expect(
      await wakeOutcomeWaits({
        deps: h.deps,
        change: { dimension: "teams", ids: ["t1"] },
        conditionEntityKinds: [],
      }),
    ).toEqual([]);
    expect(h.asked).toEqual([]);
  });
});
