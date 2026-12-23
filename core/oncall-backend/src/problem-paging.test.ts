import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";
import { loadProblemFacts, onProblemOpened } from "./problem-paging";
import type { ResolvedOnCall } from "./paging-service";

const payload = {
  problemId: "p1",
  systemId: "sys-1",
  title: "Check failing",
  severity: "critical" as const,
};
const resolved = (userIds: string[]): ResolvedOnCall => ({
  attached: true,
  policyId: null,
  scheduleId: "sch",
  unknownReason: null,
  chain: {
    repeatCount: 0,
    levels: [{ timeoutMinutes: 15, callFlowId: null, userIds }],
  },
});

function run({
  open,
  facts = { muted: false, closed: false },
  chain = resolved(["alice"]),
  systemId = "sys-1" as string | null,
}: {
  open: Awaited<
    ReturnType<Parameters<typeof onProblemOpened>[0]["paging"]["openPage"]>
  >;
  facts?: { muted: boolean; closed: boolean } | null;
  chain?: ResolvedOnCall;
  systemId?: string | null;
}) {
  const opened: unknown[] = [];
  const responders: unknown[] = [];
  return {
    opened,
    responders,
    result: onProblemOpened({
      payload: { ...payload, systemId },
      facts,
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
  test("on a system with a policy it pages, linked to the problem, from a problem source", async () => {
    const t = run({ open: { kind: "opened", pageId: "pg" } });
    expect(await t.result).toBe("paged");
    expect(t.opened).toMatchObject([
      {
        systemId: "sys-1",
        problemId: "p1",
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

  test("nothing attached does nothing", async () => {
    expect(await run({ open: { kind: "unattached" } }).result).toBe(
      "skipped-unattached",
    );
  });

  test("a problem without a system is never paged", async () => {
    const t = run({ open: { kind: "opened", pageId: "x" }, systemId: null });
    expect(await t.result).toBe("skipped-no-system");
    expect(t.opened).toEqual([]);
  });

  test("a muted or closed problem, or one that cannot be read, is never paged", async () => {
    for (const facts of [
      { muted: true, closed: false },
      { muted: false, closed: true },
      null,
    ]) {
      const t = run({ open: { kind: "opened", pageId: "x" }, facts });
      expect(await t.result).toBe("skipped-silenced");
      expect(t.opened).toEqual([]);
    }
  });
});

describe("loadProblemFacts", () => {
  test("reads the problem, and treats a deleted one as nothing to page for", async () => {
    expect(
      await loadProblemFacts({
        getProblem: async () => ({ mutedBy: null, closedAt: new Date() }),
      }),
    ).toEqual({ muted: false, closed: true });
    expect(
      await loadProblemFacts({
        getProblem: async () => {
          throw new ORPCError("NOT_FOUND");
        },
      }),
    ).toBeNull();
  });

  test("a failed lookup is thrown, so the event is delivered again", async () => {
    await expect(
      loadProblemFacts({
        getProblem: async () => {
          throw new Error("connection reset");
        },
      }),
    ).rejects.toThrow("connection reset");
  });
});
