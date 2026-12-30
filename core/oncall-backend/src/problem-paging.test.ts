import { describe, expect, test } from "bun:test";
import type { ActiveProblem } from "@checkstack/problems-common";
import { matchPagesWithProblems, onProblemOpened } from "./problem-paging";
import { FakePageStore } from "./page-store-fake";
import {
  EVERY_PROBLEM_FILTER,
  type PolicyAlertFilter,
} from "@checkstack/oncall-common";
import type { ResolvedOnCall } from "./paging-service";

const NOW = Date.parse("2026-03-01T10:00:00Z");
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);

const aProblem = (extra: Partial<ActiveProblem> = {}): ActiveProblem => ({
  id: "p1",
  systemId: "sys-1",
  kindId: "healthcheck.check-failing",
  title: "Check failing",
  severity: "critical",
  muted: false,
  episode: 1,
  noticedAt: minutesAgo(5),
  lastBadAt: minutesAgo(1),
  recovering: false,
  escalatedAt: null,
  takenAt: null,
  ...extra,
});
const resolved = (userIds: string[]): ResolvedOnCall => ({
  attached: true,
  policyId: null,
  scheduleId: "sch",
  unknownReason: null,
  alertFilter: null,
  scheduleUserIds: userIds,
  chain: {
    repeatCount: 0,
    levels: [{ timeoutMinutes: 15, callFlowId: null, userIds }],
  },
});

function run({
  open,
  problem = aProblem(),
  chain = resolved(["alice"]),
}: {
  open: Awaited<
    ReturnType<Parameters<typeof onProblemOpened>[0]["paging"]["openPage"]>
  >;
  problem?: ActiveProblem | null;
  chain?: ResolvedOnCall;
}) {
  const opened: unknown[] = [];
  const responders: unknown[] = [];
  return {
    opened,
    responders,
    result: onProblemOpened({
      problem: problem ?? undefined,
      paging: {
        openPage: async (args) => {
          opened.push(args);
          return open;
        },
      },
      resolveOnCall: async () => chain,
      setResponder: async (args) => {
        responders.push(args);
      },
    }),
  };
}

describe("a problem opened", () => {
  test("on a system with a policy it pages, linked to this time the problem started", async () => {
    const t = run({ open: { kind: "opened", pageId: "pg" } });
    expect(await t.result).toBe("paged");
    expect(t.opened).toMatchObject([
      {
        systemId: "sys-1",
        problemId: "p1",
        occurrence: { episode: 1, since: minutesAgo(5) },
        source: "problem",
        requirePolicy: true,
        title: "Check failing",
      },
    ]);
  });

  test("an existing page for it is reused, not paged twice", async () => {
    expect(await run({ open: { kind: "existing", pageId: "pg" } }).result).toBe(
      "paged",
    );
  });

  test("with a schedule but no policy nobody is paged, the on-call person becomes the responder", async () => {
    const t = run({
      open: { kind: "no-policy" },
      chain: resolved(["alice", "bob"]),
    });
    expect(await t.result).toBe("assigned");
    expect(t.responders).toEqual([
      { problemId: "p1", userId: "alice", onlyIfUnset: true },
    ]);
  });

  test("a gap in the schedule assigns nobody", async () => {
    const t = run({ open: { kind: "no-policy" }, chain: resolved([]) });
    expect(await t.result).toBe("skipped-unattached");
    expect(t.responders).toEqual([]);
  });

  test("a schedule that cannot be read is no gap: the event is tried again", async () => {
    const chain = resolved([]);
    const t = run({
      open: { kind: "no-policy" },
      chain: {
        ...chain,
        unknownReason: "GoAlert is down",
        chain: {
          ...chain.chain,
          levels: chain.chain.levels.map((l) => ({ ...l, unreadable: true })),
        },
      },
    });
    await expect(t.result).rejects.toThrow("GoAlert is down");
    expect(t.responders).toEqual([]);
  });

  test("nothing attached does nothing", async () => {
    expect(await run({ open: { kind: "unattached" } }).result).toBe(
      "skipped-unattached",
    );
  });

  test("a problem without a system is never paged", async () => {
    const t = run({
      open: { kind: "opened", pageId: "x" },
      problem: aProblem({ systemId: null }),
    });
    expect(await t.result).toBe("skipped-no-system");
    expect(t.opened).toEqual([]);
  });

  test("a muted problem, or one that is over, is never paged", async () => {
    for (const problem of [aProblem({ muted: true }), null]) {
      const t = run({ open: { kind: "opened", pageId: "x" }, problem });
      expect(await t.result).toBe("skipped-silenced");
      expect(t.opened).toEqual([]);
    }
  });

  test("when it is not known who is on call, the event is tried again", async () => {
    await expect(
      run({ open: { kind: "unknown", reason: "GoAlert is down" } }).result,
    ).rejects.toThrow("GoAlert is down");
  });
});

describe("matching pages with problems", () => {
  function match({
    problems,
    withPolicy = ["sys-1"],
    pageSize = 500,
    filter = EVERY_PROBLEM_FILTER,
  }: {
    filter?: PolicyAlertFilter;
    problems: ActiveProblem[];
    withPolicy?: string[];
    pageSize?: number;
  }) {
    const store = new FakePageStore();
    const opened: string[] = [];
    const state = { problems, down: false, failing: new Set<string>() };
    return {
      store,
      opened,
      state,
      addPage: async (
        extra: Partial<Parameters<FakePageStore["openPage"]>[0]["page"]> = {},
      ) => {
        const { page } = await store.openPage({
          page: {
            id: crypto.randomUUID(),
            systemId: "sys-1",
            problemId: "p1",
            problemEpisode: 1,
            incidentId: null,
            title: "t",
            severity: null,
            source: "problem",
            policyId: null,
            scheduleId: null,
            openedByUserId: null,
            openedAt: minutesAgo(5),
            handoffDueAt: null,
            ...extra,
          },
        });
        return page.id;
      },
      run: () =>
        matchPagesWithProblems({
          store: store as never,
          paging: {
            resolve: async ({ pageId }) => {
              if (state.failing.has(pageId)) throw new Error("cannot end");
              await store.resolve({ id: pageId, at: new Date(NOW) });
              return "done";
            },
          },
          listActiveProblems: async ({ problemIds, afterId = "" }) => {
            if (state.down) throw new Error("unreachable");
            return state.problems
              .filter((p) =>
                problemIds ? problemIds.includes(p.id) : p.id > afterId,
              )
              .slice(0, pageSize);
          },
          pageSize,
          policyFiltersFor: async ({ systemIds }) =>
            new Map(
              systemIds
                .filter((id) => withPolicy.includes(id))
                .map((id) => [id, filter]),
            ),
          openFor: async ({ problem }) => {
            if (state.failing.has(problem.id)) throw new Error("cannot open");
            opened.push(problem.id);
          },
          now: () => new Date(NOW),
        }),
    };
  }

  test("a page whose problem is over ends, although no event said so", async () => {
    const m = match({ problems: [] });
    const id = await m.addPage();
    expect(await m.run()).toEqual({ resolved: 1, opened: 0 });
    expect(m.store.pages.get(id)!.status).toBe("resolved");
  });

  test("a page of an earlier time ends, and this time gets its own", async () => {
    const m = match({ problems: [aProblem({ episode: 2 })] });
    await m.addPage();
    expect(await m.run()).toEqual({ resolved: 1, opened: 1 });
  });

  test("a failed read ends nothing", async () => {
    const m = match({ problems: [] });
    const id = await m.addPage();
    m.state.down = true;
    await expect(m.run()).rejects.toThrow("unreachable");
    expect(m.store.pages.get(id)!.status).toBe("open");
  });

  test("a problem nobody was paged for is paged, every problem is looked at", async () => {
    const m = match({
      problems: ["a", "b", "c", "d", "e"].map((id) => aProblem({ id })),
      pageSize: 2,
    });
    expect((await m.run()).opened).toBe(5);
    expect(m.opened).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("a page or problem that fails does not keep the others from being handled", async () => {
    const m = match({
      problems: ["a", "b", "c"].map((id) => aProblem({ id })),
      pageSize: 2,
    });
    const stuck = await m.addPage({ problemId: "over-1" });
    const over = await m.addPage({ problemId: "over-2" });
    m.state.failing = new Set([stuck, "a"]);
    await expect(m.run()).rejects.toThrow("(failed: 2): cannot end");
    expect(m.store.pages.get(over)!.status).toBe("resolved");
    expect(m.opened).toEqual(["b", "c"]);
  });

  test("a problem that has its page, answered or not, is not paged again", async () => {
    const m = match({ problems: [aProblem()] });
    const id = await m.addPage();
    expect((await m.run()).opened).toBe(0);
    await m.store.resolve({ id, at: new Date(NOW) });
    expect((await m.run()).opened).toBe(0);
  });

  test("leaves problems alone that must not page", async () => {
    for (const problem of [
      aProblem({ muted: true }),
      aProblem({ recovering: true }),
      aProblem({ systemId: null }),
      aProblem({ systemId: "no-policy" }),
      // Its event opens the page itself.
      aProblem({ noticedAt: minutesAgo(0.5) }),
      // Older than an alert is worth.
      aProblem({ noticedAt: minutesAgo(25 * 60) }),
      // Nothing was heard of it for hours.
      aProblem({ noticedAt: minutesAgo(180), lastBadAt: minutesAgo(120) }),
    ]) {
      expect((await match({ problems: [problem] }).run()).opened).toBe(0);
    }
  });

  const critical: PolicyAlertFilter = {
    minSeverity: "error",
    problemKindIds: null,
  };

  test("the reconciliation does not open what the filter holds back", async () => {
    const m = match({
      problems: [aProblem({ severity: "warning" })],
      filter: critical,
    });
    expect((await m.run()).opened).toBe(0);
    expect(m.opened).toEqual([]);
  });

  test("the reconciliation opens a rise whose event was lost, however old the problem", async () => {
    const risen = aProblem({
      noticedAt: minutesAgo(3 * 24 * 60),
      escalatedAt: minutesAgo(5),
    });
    const m = match({ problems: [risen], filter: critical });
    expect((await m.run()).opened).toBe(1);
    // Alerting for every severity, a rise is no news.
    expect((await match({ problems: [risen] }).run()).opened).toBe(0);
  });

  test("the reconciliation alerts for a problem a changed policy now covers, unless a person has it", async () => {
    const warning = aProblem({ severity: "warning" });
    expect((await match({ problems: [warning] }).run()).opened).toBe(1);
    const taken = aProblem({ severity: "warning", takenAt: minutesAgo(2) });
    expect((await match({ problems: [taken] }).run()).opened).toBe(0);
    // Taken during an earlier time it started: that was another one.
    const earlier = aProblem({ takenAt: minutesAgo(60) });
    expect((await match({ problems: [earlier] }).run()).opened).toBe(1);
    // It got worse after the person took it.
    const worse = aProblem({
      takenAt: minutesAgo(4),
      escalatedAt: minutesAgo(3),
    });
    expect((await match({ problems: [worse], filter: critical }).run()).opened).toBe(1);
  });
});

describe("a problem that resolved before the page could open", () => {
  test("is skipped, not retried", async () => {
    expect(
      await onProblemOpened({
        problem: aProblem(),
        paging: { openPage: async () => ({ kind: "closed" }) },
        resolveOnCall: async () => {
          throw new Error("not asked");
        },
        setResponder: async () => {
          throw new Error("not asked");
        },
      }),
    ).toBe("skipped-over");
  });
});

describe("a problem and a policy's filter", () => {
  const critical: PolicyAlertFilter = {
    minSeverity: "error",
    problemKindIds: null,
  };

  test("gives the policy the problem to judge, and why", async () => {
    const t = run({ open: { kind: "opened", pageId: "pg" } });
    await t.result;
    expect(t.opened).toMatchObject([
      {
        onlyWhen: {
          severity: "critical",
          kindId: "healthcheck.check-failing",
          cause: "started",
        },
      },
    ]);
  });

  test("held back, it still gets the person on call as its responder", async () => {
    const t = run({
      open: {
        kind: "filtered",
        decision: "below-severity",
        scheduleUserIds: ["carol"],
      },
    });
    expect(await t.result).toBe("skipped-filtered");
    expect(t.responders).toEqual([
      { problemId: "p1", userId: "carol", onlyIfUnset: true },
    ]);
  });

  test("a rise changes no responder", async () => {
    const responders: unknown[] = [];
    for (const kind of ["filtered", "no-policy"] as const) {
      await onProblemOpened({
        problem: aProblem(),
        cause: "rose",
        paging: {
          openPage: async () =>
            kind === "filtered"
              ? {
                  kind,
                  decision: "nothing-to-raise",
                  scheduleUserIds: ["carol"],
                }
              : { kind },
        },
        resolveOnCall: async () => resolved(["carol"]),
        setResponder: async (args) => {
          responders.push(args);
        },
      });
    }
    expect(responders).toEqual([]);
  });
});
