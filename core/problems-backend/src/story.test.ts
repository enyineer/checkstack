import { describe, expect, it } from "bun:test";
import type { ProblemStory } from "@checkstack/problems-common";
import {
  applyReport,
  applyTimer,
  type LifecycleReport,
  type ProblemRecord,
} from "./lifecycle";
import { effectiveStory, effectiveStoryOrNull, rowToSummary, type ProblemRow } from "./store";

const MIN = 60_000;
const T0 = new Date("2026-01-01T00:00:00Z");
const kind = { clear: "edge" as const, notifyOnDeescalate: false };

const text = (key: string) => ({ key: `demo.${key}`, default: key });

function story(failing: string[], extraOk: string[] = []): ProblemStory {
  return {
    headline: text("headline"),
    findings: [
      {
        id: "g",
        symptom: text("symptom"),
        items: [
          ...failing.map((id) => ({ id, label: text(id), state: "failing" as const, facts: [] })),
          ...extraOk.map((id) => ({ id, label: text(id), state: "ok" as const, facts: [] })),
        ],
      },
    ],
    links: [],
  };
}

function report(overrides: Partial<LifecycleReport> & { at?: number } = {}): LifecycleReport {
  const { at = 0, ...rest } = overrides;
  return {
    condition: "bad",
    severity: "error",
    title: "API failing",
    summary: null,
    evidence: {},
    observedAt: new Date(T0.getTime() + at),
    recoveryMs: 2 * MIN,
    flapLookbackMs: undefined,
    ...rest,
  };
}

function open(r: LifecycleReport): ProblemRecord {
  const d = applyReport({ current: null, latest: null, report: r, kind, mutedNow: null });
  if (d.action !== "create") throw new Error("expected create");
  return { id: "p1", ...d.record };
}

function next(current: ProblemRecord, r: LifecycleReport): ProblemRecord {
  const d = applyReport({ current, latest: current, report: r, kind, mutedNow: null });
  if (d.action !== "update") throw new Error(`expected update, got ${d.action}`);
  return d.record;
}

describe("story persistence in the lifecycle", () => {
  it("freezes the story at open and keeps it as latest", () => {
    const record = open(report({ story: story(["a", "b"]) }));
    expect(record.storyAtOpen?.findings[0]!.items).toHaveLength(2);
    // Nothing measured yet: no trend is claimed.
    expect(record.storyLatest?.trend).toBeUndefined();
    expect(record.storyAtClose).toBeNull();
  });

  it("recomputes latest and its trend on every report; the story at open stays frozen", () => {
    let record = open(report({ story: story(["a"]) }));
    record = next(record, report({ at: MIN, story: story(["a", "b", "c"]) }));
    expect(record.storyLatest?.trend).toBe("worse");
    expect(record.storyAtOpen?.findings[0]!.items).toHaveLength(1);
    record = next(record, report({ at: 2 * MIN, story: story([], ["a"]) }));
    expect(record.storyLatest?.trend).toBe("better");
  });

  it("a report without a story keeps the stored one", () => {
    let record = open(report({ story: story(["a"]) }));
    record = next(record, report({ at: MIN }));
    expect(record.storyLatest?.findings[0]!.items[0]!.id).toBe("a");
  });

  it("freezes the story at close", () => {
    let record = open(report({ story: story(["a", "b"]) }));
    record = next(record, report({ at: MIN, condition: "clear", story: story([], ["a", "b"]) }));
    const closed = applyTimer({ current: record, now: new Date(T0.getTime() + 10 * MIN) });
    if (closed.action !== "update") throw new Error("expected update");
    expect(closed.record.state).toBe("closed");
    expect(closed.record.storyAtClose?.trend).toBe("better");
  });

  it("a problem without any story stays null (old rows, kinds that send none)", () => {
    const record = open(report());
    expect(record.storyAtOpen).toBeNull();
    expect(record.storyLatest).toBeNull();
  });

  it("the first story an old problem receives becomes its baseline", () => {
    let record = open(report());
    record = next(record, report({ at: MIN, story: story(["a"]) }));
    expect(record.storyAtOpen?.findings[0]!.items).toHaveLength(1);
  });
});

function row(overrides: Partial<ProblemRow> = {}): ProblemRow {
  return {
    id: "p-1",
    kindId: "demo.gone",
    dedupeKey: "k",
    key: {},
    keyVersion: 1,
    gateId: "g",
    systemId: null,
    environmentId: null,
    state: "open",
    severity: "error",
    title: "Metric stream failing",
    summary: "4 metrics stopped",
    openedAt: T0,
    backfilled: false,
    lastBadAt: T0,
    recoveringSince: null,
    closeAt: null,
    closedAt: null,
    flapCount: 0,
    flapStartedAt: null,
    occurrence: 1,
    recoveryMs: 120_000,
    flapLookbackMs: null,
    evidenceAtOpen: {},
    evidenceAtClose: null,
    evidenceLatest: {},
    evidenceVersion: 1,
    storyAtOpen: null,
    storyLatest: null,
    storyAtClose: null,
    observedAt: T0,
    mutedByKind: null,
    mutedById: null,
    openNotified: true,
    announcedSeverity: null,
    responderUserId: null,
    responderPickedAt: null,
    seq: 1,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

describe("effective story on the read side", () => {
  it("builds a default story from the summary (else the title) for an old row, with no ids", () => {
    const withSummary = effectiveStory({ row: row() });
    expect(withSummary.headline.default).toBe("4 metrics stopped");
    expect(withSummary.findings).toEqual([]);
    expect(effectiveStory({ row: row({ summary: null }) }).headline.default).toBe(
      "Metric stream failing",
    );
    expect(effectiveStoryOrNull({ row: row() })).toBeNull();
  });

  it("reads latest while not closed and the closing story once closed", () => {
    const latest = story(["a"]);
    const atClose = story([], ["a"]);
    expect(effectiveStory({ row: row({ storyLatest: latest }) })).toEqual(latest);
    expect(
      effectiveStory({
        row: row({ state: "closed", closedAt: T0, storyLatest: latest, storyAtClose: atClose }),
      }),
    ).toEqual(atClose);
  });

  it("exposes the trend on the summary and never a raw kind id for an unregistered kind", () => {
    const summary = rowToSummary({
      // An older release stored "same" for it; the stories themselves decide.
      row: row({ storyAtOpen: story(["a"]), storyLatest: { ...story(["a", "b"]), trend: "same" } }),
      labels: { labelOf: () => undefined },
    });
    expect(summary.trend).toBe("worse");
    expect(summary.kindLabel).toBe("Unknown problem type");
    expect(summary.kindLabel).not.toContain("demo");
  });
});
