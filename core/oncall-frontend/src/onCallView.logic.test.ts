import { describe, expect, test } from "bun:test";
import type { OnCallResult, Shift } from "@checkstack/oncall-common";
import {
  alertPlan,
  alertQuestion,
  chunkContaining,
  joinNames,
  onCallNowText,
  summarizeOnCall,
} from "./onCallView.logic";

const shift = (
  userId: string | null,
  name: string | null,
  start = "2026-01-01T00:00:00Z",
): Shift => ({
  user: { userId, name },
  start: new Date(start),
  end: new Date("2026-01-08T00:00:00Z"),
});

const result = (over: Partial<OnCallResult>): OnCallResult => ({
  attached: true,
  source: { kind: "system", id: "s", name: "checkout" },
  schedule: { id: "sch", name: "Platform" },
  policy: null,
  at: new Date("2026-01-01T00:00:00Z"),
  current: [shift("a", "Alice")],
  next: [],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
  ...over,
});

describe("joinNames", () => {
  test("reads like a sentence and drops repeats", () => {
    expect(joinNames({ shifts: [shift("a", "Alice")] })).toBe("Alice");
    expect(
      joinNames({ shifts: [shift("a", "Alice"), shift("b", "Bob")] }),
    ).toBe("Alice and Bob");
    expect(
      joinNames({
        shifts: [shift("a", "Alice"), shift("b", "Bob"), shift("c", "Cy")],
      }),
    ).toBe("Alice, Bob and Cy");
    expect(
      joinNames({ shifts: [shift("a", "Alice"), shift("a", "Alice")] }),
    ).toBe("Alice");
    expect(joinNames({ shifts: [shift(null, null)] })).toBe("someone");
  });
});

describe("summarizeOnCall", () => {
  test("an unattached target says so, with no names", () => {
    const summary = summarizeOnCall({
      result: result({
        attached: false,
        source: null,
        schedule: null,
        current: [],
      }),
      targetKind: "system",
    });
    expect(summary.tone).toBe("unattached");
    expect(summary.next).toBeNull();
  });

  test("names who is on call now and the next handoff", () => {
    const summary = summarizeOnCall({
      result: result({ next: [shift("b", "Bob", "2026-01-08T09:00:00Z")] }),
      targetKind: "system",
    });
    expect(summary.tone).toBe("on-call");
    expect(summary.headline).toBe("Alice");
    expect(summary.next).toEqual({
      names: "Bob",
      start: new Date("2026-01-08T09:00:00Z"),
    });
    expect(summary.inheritedFrom).toBeNull();
  });

  test("a gap is not reported as nobody being configured", () => {
    const summary = summarizeOnCall({
      result: result({ current: [] }),
      targetKind: "system",
    });
    expect(summary.tone).toBe("gap");
    expect(summary.headline).toContain("gap");
  });

  test("an answer from a group is marked as inherited", () => {
    const summary = summarizeOnCall({
      result: result({ source: { kind: "group", id: "g", name: "Payments" } }),
      targetKind: "system",
    });
    expect(summary.inheritedFrom).toBe("Inherited from the group Payments");
  });

  test("escalation levels after the first become follow-ups", () => {
    const summary = summarizeOnCall({
      result: result({
        escalation: [
          {
            position: 0,
            timeoutMinutes: 15,
            callFlowId: null,
            users: [{ userId: "a", name: "Alice" }],
          },
          {
            position: 1,
            timeoutMinutes: 30,
            callFlowId: null,
            users: [
              { userId: "c", name: "Carol" },
              { userId: null, name: "Gina" },
            ],
          },
        ],
      }),
      targetKind: "team",
    });
    // Gina has no Checkstack user, so she is never alerted and not promised.
    expect(summary.followUps).toEqual(["15 min later: Carol"]);
  });

  const level = (position: number, timeoutMinutes: number, ...names: string[]) => ({
    position,
    timeoutMinutes,
    callFlowId: null,
    users: names.map((name) => ({ userId: name, name })),
  });
  const threeSteps = [
    level(0, 5, "Ada"),
    level(1, 10, "Bo"),
    level(2, 10, "Cy", "Di"),
    level(3, 60, "Ed"),
  ];

  test("the times of the steps count from the start, so they always grow (BC-6, GH-65)", () => {
    const { steps } = alertPlan({ escalation: threeSteps });
    const times = steps.map((step) => step.afterMinutes);
    expect(times).toEqual([0, 5, 15, 25]);
    for (const [index, time] of times.entries()) {
      if (index > 0) expect(time).toBeGreaterThan(times[index - 1]!);
    }
    const summary = summarizeOnCall({
      result: result({
        current: [shift("Ada", "Ada")],
        escalation: threeSteps,
      }),
      targetKind: "system",
    });
    expect(summary.followUps).toEqual([
      "5 min later: Bo",
      "15 min later: Cy and Di",
      "25 min later: Ed",
    ]);
  });

  test("says who is alerted at once when that is not the person on call", () => {
    const summary = summarizeOnCall({
      result: result({ escalation: threeSteps.slice(0, 2) }),
      targetKind: "system",
    });
    expect(summary.followUps).toEqual(["At once: Ada", "5 min later: Bo"]);
    expect(summary.namesFirstStep).toBe(true);
  });

  test("a step that alerts nobody is skipped without waiting, like the escalation does", () => {
    const escalation = [level(0, 5), level(1, 10, "Bo"), level(2, 10, "Cy")];
    expect(alertPlan({ escalation }).steps.map((s) => s.afterMinutes)).toEqual([0, 10]);
    const summary = summarizeOnCall({
      result: result({ current: [], escalation }),
      targetKind: "system",
    });
    expect(summary.followUps).toEqual([
      "At once: Bo",
      "10 min later: Cy",
      "Step 1 is skipped: nobody is on call",
    ]);
  });

  test("the question says when the next step is the same person", () => {
    const steps = [
      { step: 1, afterMinutes: 0, names: ["Bo"] },
      { step: 2, afterMinutes: 5, names: ["Bo"] },
    ];
    expect(alertQuestion({ plan: { steps, skipped: [] }, systemName: "api" })?.next).toBe(
      "If nobody answers in 5 minutes, Bo is alerted again.",
    );
  });

  // Regression (fin/7): "Alert Ada? If nobody answers, Ada, Bo and Cy are next."
  test("the question says who is alerted again and who is new in the next step", () => {
    const next = (first: string[], second: string[]) =>
      alertQuestion({
        plan: {
          steps: [
            { step: 1, afterMinutes: 0, names: first },
            { step: 2, afterMinutes: 5, names: second },
          ],
          skipped: [],
        },
        systemName: "api",
      })?.next;
    expect(next(["Ada"], ["Ada", "Bo", "Cy"])).toBe(
      "If nobody answers in 5 minutes, Ada is alerted again, together with Bo and Cy.",
    );
    expect(next(["Ada", "Bo"], ["Cy", "Bo", "Ada"])).toBe(
      "If nobody answers in 5 minutes, Bo and Ada are alerted again, together with Cy.",
    );
    expect(next(["Ada"], ["Bo", "Cy"])).toBe("If nobody answers in 5 minutes, Bo and Cy are next.");
  });

  test("the question names the person, the system and who is next (BC-5)", () => {
    expect(
      alertQuestion({
        plan: alertPlan({ escalation: threeSteps }),
        systemName: "checkout-api",
      }),
    ).toEqual({
      title: "Alert Ada for checkout-api?",
      next: "If nobody answers in 5 minutes, Bo is next.",
    });
    expect(
      alertQuestion({ plan: alertPlan({ escalation: [level(0, 5)] }), systemName: "x" }),
    ).toBeNull();
  });
});

describe("onCallNowText", () => {
  test("names the people, and keeps nobody apart from unknown (GH-64)", () => {
    const now = (names: string[], unknownReason: string | null = null) =>
      onCallNowText({
        answer: {
          current: names.map((name) => ({ userId: name, name })),
          unknownReason,
        },
      });
    expect(now(["Ada", "Bo"])).toEqual({ text: "Ada and Bo", tone: "person" });
    expect(now(["Ada", "Bo", "Cy", "Di"]).text).toBe("Ada, Bo and 2 others");
    expect(now([])).toEqual({ text: "Nobody", tone: "gap" });
    expect(now([], "GoAlert did not answer")).toEqual({
      text: "Unknown",
      tone: "unknown",
      detail: "GoAlert did not answer",
    });
    expect(onCallNowText({ answer: undefined }).tone).toBe("unknown");
  });
});

describe("chunkContaining", () => {
  const ids = Array.from({ length: 450 }, (_, i) => `g${i}`);
  test("rows of the first 200 share the first chunk", () => {
    expect(chunkContaining({ ids, id: "g0", size: 200 })).toHaveLength(200);
    expect(chunkContaining({ ids, id: "g199", size: 200 })[0]).toBe("g0");
  });
  test("a row past the cap gets the chunk it is in, never none", () => {
    const chunk = chunkContaining({ ids, id: "g205", size: 200 });
    expect(chunk[0]).toBe("g200");
    expect(chunk).toContain("g205");
    expect(chunkContaining({ ids, id: "g449", size: 200 })).toHaveLength(50);
  });
  test("every id of the table is covered by exactly one chunk request", () => {
    const covered = new Set(
      ids.flatMap((id) => chunkContaining({ ids, id, size: 200 })),
    );
    expect(covered.size).toBe(450);
  });
  test("an id outside the list is asked for alone", () => {
    expect(chunkContaining({ ids, id: "nope", size: 200 })).toEqual(["nope"]);
  });
});
