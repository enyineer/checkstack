import { describe, expect, test } from "bun:test";
import {
  isBefore,
  pageNotificationKey,
  planFrom,
  planOpen,
  transition,
  type PagingChain,
  type PageState,
} from "./paging";

const level = (
  userIds: string[],
  timeoutMinutes = 10,
  callFlowId: string | null = null,
) => ({
  userIds,
  timeoutMinutes,
  callFlowId,
});

const chain = (
  levels: PagingChain["levels"],
  repeatCount = 0,
): PagingChain => ({
  levels,
  repeatCount,
});

const open = (levelIndex = 0, cycle = 0): PageState => ({
  status: "open",
  level: levelIndex,
  cycle,
});

describe("planOpen", () => {
  test("notifies level 0 with its users, timeout and call flow", () => {
    const plan = planOpen({ chain: chain([level(["a", "b"], 5, "flow-1")]) });
    expect(plan).toEqual({
      kind: "notify",
      level: 0,
      cycle: 0,
      userIds: ["a", "b"],
      callFlowId: "flow-1",
      timeoutMinutes: 5,
      skipped: [],
    });
  });

  test("a level reaching nobody is skipped without waiting", () => {
    const plan = planOpen({ chain: chain([level([]), level(["b"])]) });
    expect(plan).toMatchObject({ kind: "notify", level: 1, userIds: ["b"] });
    expect(plan.skipped).toEqual([
      { level: 0, cycle: 0, reason: "nobody-on-call" },
    ]);
  });

  test("a chain that reaches nobody expires at once, saying so", () => {
    const plan = planOpen({ chain: chain([level([]), level([])], 3) });
    expect(plan.kind).toBe("expire");
    if (plan.kind === "expire") expect(plan.reason).toBe("nobody-on-call");
    expect(plan.skipped.length).toBeGreaterThanOrEqual(2);
  });

  test("an empty chain expires", () => {
    expect(planOpen({ chain: chain([]) }).kind).toBe("expire");
  });

  test("duplicate users of a level are reached once", () => {
    const plan = planOpen({ chain: chain([level(["a", "a", "b"])]) });
    expect(plan).toMatchObject({ userIds: ["a", "b"] });
  });
});

describe("timeout", () => {
  const two = chain([level(["a"]), level(["b"])], 1);

  test("moves to the next level and keeps the page open", () => {
    const result = transition({
      state: open(0, 0),
      chain: two,
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(result.kind).toBe("escalate");
    if (result.kind !== "escalate") return;
    expect(result.state).toEqual({ status: "open", level: 1, cycle: 0 });
    expect(result.plan).toMatchObject({
      kind: "notify",
      level: 1,
      userIds: ["b"],
    });
  });

  test("after the last level it repeats the chain, then expires", () => {
    const repeat = transition({
      state: open(1, 0),
      chain: two,
      event: { type: "timeout", level: 1, cycle: 0 },
    });
    expect(repeat.kind).toBe("escalate");
    if (repeat.kind === "escalate") {
      expect(repeat.state).toEqual({ status: "open", level: 0, cycle: 1 });
      expect(repeat.plan).toMatchObject({ kind: "notify", level: 0, cycle: 1 });
    }
    const expired = transition({
      state: open(1, 1),
      chain: two,
      event: { type: "timeout", level: 1, cycle: 1 },
    });
    expect(expired.kind).toBe("escalate");
    if (expired.kind === "escalate") {
      expect(expired.state.status).toBe("expired");
      expect(expired.plan).toMatchObject({
        kind: "expire",
        reason: "exhausted",
      });
    }
  });

  test("repeatCount 0 expires after the last level", () => {
    const result = transition({
      state: open(0, 0),
      chain: chain([level(["a"])], 0),
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(result.kind === "escalate" && result.state.status).toBe("expired");
  });

  test("a timer of an earlier or later position is stale", () => {
    for (const [lv, cy] of [
      [0, 0],
      [2, 0],
      [1, 1],
    ] as const) {
      const result = transition({
        state: open(1, 0),
        chain: two,
        event: { type: "timeout", level: lv, cycle: cy },
      });
      expect(result).toMatchObject({ kind: "noop", reason: "stale-timer" });
    }
  });

  test("a timer never moves an acknowledged, resolved or expired page", () => {
    for (const status of ["acknowledged", "resolved", "expired"] as const) {
      const result = transition({
        state: { status, level: 0, cycle: 0 },
        chain: two,
        event: { type: "timeout", level: 0, cycle: 0 },
      });
      expect(result).toMatchObject({ kind: "noop", reason: "not-open" });
    }
  });

  test("skips empty levels when escalating", () => {
    const result = transition({
      state: open(0, 0),
      chain: chain([level(["a"]), level([]), level(["c"])]),
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(result.kind).toBe("escalate");
    if (result.kind === "escalate") {
      expect(result.plan).toMatchObject({ kind: "notify", level: 2 });
      expect(result.plan.skipped).toEqual([
        { level: 1, cycle: 0, reason: "nobody-on-call" },
      ]);
    }
  });
});

describe("policy edited mid-page", () => {
  test("a policy shortened below the page's level ends or repeats the chain instead of throwing", () => {
    const shortened = chain([level(["a"])], 0);
    const result = transition({
      state: open(3, 0),
      chain: shortened,
      event: { type: "timeout", level: 3, cycle: 0 },
    });
    expect(result.kind === "escalate" && result.state.status).toBe("expired");
  });

  test("a policy that gained levels continues into them", () => {
    const grown = chain([level(["a"]), level(["b"]), level(["c"])]);
    const result = transition({
      state: open(1, 0),
      chain: grown,
      event: { type: "timeout", level: 1, cycle: 0 },
    });
    expect(result.kind === "escalate" && result.plan).toMatchObject({
      kind: "notify",
      level: 2,
    });
  });

  test("a level whose only user was removed is skipped", () => {
    const result = transition({
      state: open(0, 0),
      chain: chain([level(["gone-user-removed"]), level([]), level(["c"])]),
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(result.kind === "escalate" && result.plan).toMatchObject({
      kind: "notify",
      level: 2,
    });
  });

  test("a policy that lost all targets expires the page on the next timeout", () => {
    const result = transition({
      state: open(0, 0),
      chain: chain([level([]), level([])], 2),
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(result.kind === "escalate" && result.state.status).toBe("expired");
  });
});

describe("acknowledge and resolve races", () => {
  const c = chain([level(["a"]), level(["b"])], 1);

  test("acknowledging an open page stops it, at any level", () => {
    for (const state of [open(0, 0), open(1, 0), open(0, 1)]) {
      const result = transition({
        state,
        chain: c,
        event: { type: "acknowledge" },
      });
      expect(result.kind).toBe("acknowledged");
      expect(result.state).toEqual({ ...state, status: "acknowledged" });
    }
  });

  test("a double acknowledge is a noop", () => {
    const first = transition({
      state: open(),
      chain: c,
      event: { type: "acknowledge" },
    });
    const second = transition({
      state: first.state,
      chain: c,
      event: { type: "acknowledge" },
    });
    expect(second).toMatchObject({
      kind: "noop",
      reason: "already-acknowledged",
    });
  });

  test("acknowledge then a late timeout leaves the page acknowledged", () => {
    const acked = transition({
      state: open(0, 0),
      chain: c,
      event: { type: "acknowledge" },
    });
    const late = transition({
      state: acked.state,
      chain: c,
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(late).toMatchObject({ kind: "noop", reason: "not-open" });
    expect(late.state.status).toBe("acknowledged");
  });

  test("a timeout that wins the race is followed by an acknowledge of the new level", () => {
    const escalated = transition({
      state: open(0, 0),
      chain: c,
      event: { type: "timeout", level: 0, cycle: 0 },
    });
    expect(escalated.kind).toBe("escalate");
    const acked = transition({
      state: escalated.state,
      chain: c,
      event: { type: "acknowledge" },
    });
    expect(acked.kind).toBe("acknowledged");
    expect(acked.state.level).toBe(1);
  });

  test("acknowledging a resolved or expired page changes nothing", () => {
    for (const status of ["resolved", "expired"] as const) {
      const result = transition({
        state: { status, level: 0, cycle: 0 },
        chain: c,
        event: { type: "acknowledge" },
      });
      expect(result).toMatchObject({ kind: "noop", reason: "closed" });
    }
  });

  test("resolve closes an open or acknowledged page, once", () => {
    for (const status of ["open", "acknowledged"] as const) {
      const result = transition({
        state: { status, level: 1, cycle: 0 },
        chain: c,
        event: { type: "resolve" },
      });
      expect(result.kind).toBe("resolved");
      expect(result.state.status).toBe("resolved");
    }
    expect(
      transition({
        state: { status: "resolved", level: 0, cycle: 0 },
        chain: c,
        event: { type: "resolve" },
      }),
    ).toMatchObject({ kind: "noop", reason: "already-resolved" });
    expect(
      transition({
        state: { status: "expired", level: 0, cycle: 0 },
        chain: c,
        event: { type: "resolve" },
      }),
    ).toMatchObject({ kind: "noop", reason: "closed" });
  });

  test("resolve then a late timeout or acknowledge changes nothing", () => {
    const resolved = transition({
      state: open(),
      chain: c,
      event: { type: "resolve" },
    });
    expect(
      transition({
        state: resolved.state,
        chain: c,
        event: { type: "timeout", level: 0, cycle: 0 },
      }).state.status,
    ).toBe("resolved");
    expect(
      transition({
        state: resolved.state,
        chain: c,
        event: { type: "acknowledge" },
      }).state.status,
    ).toBe("resolved");
  });
});

describe("planFrom and keys", () => {
  test("planFrom resumes at a position and continues into the next pass", () => {
    const c = chain([level(["a"]), level([])], 1);
    const plan = planFrom({ chain: c, from: { level: 1, cycle: 0 } });
    expect(plan).toMatchObject({ kind: "notify", level: 0, cycle: 1 });
  });

  test("isBefore orders by cycle then level", () => {
    expect(
      isBefore({ a: { level: 5, cycle: 0 }, b: { level: 0, cycle: 1 } }),
    ).toBe(true);
    expect(
      isBefore({ a: { level: 1, cycle: 1 }, b: { level: 0, cycle: 1 } }),
    ).toBe(false);
    expect(
      isBefore({ a: { level: 1, cycle: 1 }, b: { level: 1, cycle: 1 } }),
    ).toBe(false);
  });

  test("the notification key is stable per page, pass and level", () => {
    expect(pageNotificationKey({ pageId: "p", level: 2, cycle: 1 })).toBe(
      "oncall.page:p:1:2",
    );
  });

  test("a full walk visits every level of every pass once, in order", () => {
    const c = chain([level(["a"]), level(["b"]), level(["c"])], 2);
    let state: PageState = open();
    const visited: string[] = ["0:0"];
    for (let guard = 0; guard < 50; guard++) {
      const step = transition({
        state,
        chain: c,
        event: { type: "timeout", level: state.level, cycle: state.cycle },
      });
      if (step.kind !== "escalate") break;
      state = step.state;
      if (state.status === "expired") break;
      visited.push(`${state.cycle}:${state.level}`);
    }
    expect(visited).toEqual([
      "0:0",
      "0:1",
      "0:2",
      "1:0",
      "1:1",
      "1:2",
      "2:0",
      "2:1",
      "2:2",
    ]);
    expect(state.status).toBe("expired");
  });
});
