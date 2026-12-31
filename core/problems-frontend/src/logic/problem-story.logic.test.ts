import { describe, expect, it } from "bun:test";
import { diffStories, type ProblemStory, type ResolvedStoryLink } from "@checkstack/problems-common";
import {
  chipOverflow,
  factValueText,
  findingStateLabel,
  groupSummary,
  headlineFacts,
  healthyFoldLabel,
  humanizeKey,
  partitionLinks,
  splitHealthyItems,
  trendLabel,
  whatHappened,
} from "./problem-story.logic";

const t = (key: string) => ({ key: `demo.${key}`, default: key });
const item = (id: string, state: "failing" | "ok", value?: string) => ({
  id,
  label: t(id),
  state,
  facts: value === undefined ? [] : [{ field: t("age"), value }],
});
const story = (items: ReturnType<typeof item>[]): ProblemStory => ({
  headline: t("h"),
  findings: [{ id: "g", symptom: t("s"), items }],
  links: [],
});

describe("problem story logic", () => {
  const diff = diffStories({
    atOpen: story([item("a", "failing", "246 s"), item("b", "failing", "1 s"), item("c", "failing", "2 s"), item("d", "ok")]),
    later: story([item("a", "failing", "786 s"), item("b", "failing", "1 s"), item("c", "ok"), item("d", "failing", "9 s"), item("e", "ok")]),
  });

  it("summarizes a group and folds healthy items", () => {
    expect(groupSummary({ group: diff.groups[0]! })).toBe("3 failing, 1 recovered");
    const { attention, healthy } = splitHealthyItems({ items: diff.groups[0]!.items });
    expect(attention.map((i) => i.id)).toEqual(["a", "b", "d", "c"]);
    expect(healthy.map((i) => i.id)).toEqual(["e"]);
    expect(healthyFoldLabel({ count: 1 })).toBe("1 item OK");
    expect(healthyFoldLabel({ count: 4 })).toBe("4 items OK");
  });

  it("says the value now and what it was", () => {
    const fact = diff.groups[0]!.items.find((i) => i.id === "a")!.facts[0]!;
    expect(factValueText({ fact })).toBe("786 s, was 246 s");
    const same = diff.groups[0]!.items.find((i) => i.id === "b")!.facts[0]!;
    expect(factValueText({ fact: same })).toBe("1 s");
  });

  it("picks at most three headline facts from items that need attention, moved facts first", () => {
    const facts = headlineFacts({ diff });
    expect(facts.map((f) => f.itemId)).toEqual(["a", "b", "d"]);
    expect(headlineFacts({ diff, limit: 1 })).toHaveLength(1);
  });

  it("shows an item that fails two rules once, with the fact that moved", () => {
    const twoRules = (latency: string): ProblemStory => ({
      headline: t("h"),
      findings: [
        { id: "status", symptom: t("s"), items: [item("a", "failing", "404")] },
        { id: "slow", symptom: t("s"), items: [item("a", "failing", latency)] },
      ],
      links: [],
    });
    const facts = headlineFacts({
      diff: diffStories({ atOpen: twoRules("1 s"), later: twoRules("9 s") }),
    });
    expect(facts.map((f) => [f.itemId, f.fact.now])).toEqual([["a", "9 s"]]);
  });

  it("formats a measured value", () => {
    const fact = {
      field: t("age"),
      now: { type: "number" as const, value: 1870, unit: "jobs" },
      before: { type: "number" as const, value: 640, unit: "jobs" },
      changed: true,
    };
    expect(factValueText({ fact })).toBe("1,870 jobs, was 640 jobs");
  });

  it("claims a trend only when there is one, and never for a closed problem", () => {
    expect(trendLabel({ trend: "worse", closed: false })).toBe("Getting worse");
    expect(trendLabel({ trend: "better", closed: false })).toBe("Getting better");
    expect(trendLabel({ trend: "same", closed: false })).toBeUndefined();
    expect(trendLabel({ trend: undefined, closed: false })).toBeUndefined();
    expect(trendLabel({ trend: "better", closed: true })).toBeUndefined();
  });

  describe("what happened, for a closed problem", () => {
    const told = (args: { open: string | null; close: string; failing: number }) =>
      whatHappened({
        title: "Checkout failing",
        story: { ...story([]), headline: t(args.close) },
        storyAtOpen: args.open === null ? null : { ...story([]), headline: t(args.open) },
        failingAtClose: args.failing,
        headlineText: (s) => s.headline.default,
      });

    it("tells the start and a different end", () => {
      expect(told({ open: "4 of 5 checks fail", close: "All checks answer again", failing: 0 })).toEqual({
        started: "4 of 5 checks fail",
        ended: "All checks answer again",
      });
    });

    it("does not pass the last bad story off as the end", () => {
      expect(told({ open: "2 checks fail", close: "4 checks fail", failing: 4 })).toEqual({
        started: "2 checks fail",
      });
    });

    it("repeats neither the title nor the start", () => {
      expect(told({ open: "Checkout failing", close: "Checkout failing", failing: 0 })).toEqual({});
      expect(told({ open: null, close: "It was slow", failing: 0 })).toEqual({ started: "It was slow" });
    });
  });

  it("words a closed problem's still-failing items as history, not a live failure", () => {
    expect(findingStateLabel({ state: "failing", closed: true })).toBe("Was failing");
    expect(findingStateLabel({ state: "failing" })).toBe("Failing");
    expect(findingStateLabel({ state: "recovered", closed: true })).toBe("Recovered");
    const group = { counts: { failing: 1, new: 0, recovered: 0, ok: 0 } } as Parameters<
      typeof groupSummary
    >[0]["group"];
    expect(groupSummary({ group, closed: true })).toBe("1 affected");
    expect(groupSummary({ group })).toBe("1 failing");
  });

  it("limits chips", () => {
    expect(chipOverflow({ total: 6, limit: 4 })).toBe("+2 more");
    expect(chipOverflow({ total: 4, limit: 4 })).toBeNull();
  });

  it("partitions links by role", () => {
    const link = (role: "subject" | "primary" | "related", id: string): ResolvedStoryLink => ({
      link: { namespace: "n", kindId: "k", label: t(id), resourceType: "r", resourceId: id, role },
      name: id,
      href: `/${id}`,
    });
    const parts = partitionLinks({ links: [link("related", "r1"), link("subject", "s1"), link("primary", "p1")] });
    expect(parts.subjects.map((l) => l.name)).toEqual(["s1"]);
    expect(parts.primary?.name).toBe("p1");
    expect(parts.related.map((l) => l.name)).toEqual(["r1"]);
  });

  it("humanizes evidence field names", () => {
    expect(humanizeKey({ key: "satelliteName" })).toBe("Satellite name");
    expect(humanizeKey({ key: "failing_checks" })).toBe("Failing checks");
  });
});
