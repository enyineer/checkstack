import { describe, expect, it } from "bun:test";
import { measuredValueText, resolveStoredText } from "@checkstack/common";
import { normalizeStory } from "@checkstack/problems-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { sloBreachProblem } from "@checkstack/slo-common";
import { sloBreachProblemReport } from "./problems";
import { sloBreachProblemStory } from "./problem-story";

const objective = { id: "obj-1", systemId: "sys-1", target: 99.9, windowDays: 30 };
const input = {
  objective,
  systemName: "Checkout",
  budgetRemainingPercent: -12.3456,
  availability: 99.82,
};

describe("sloBreachProblemStory", () => {
  it("names the system, the goal and the measured availability", () => {
    const story = sloBreachProblemStory(input);
    expect(resolveStoredText(story.headline)).toBe(
      "SLO missed on Checkout: up 99.82% of the last 30 days, target 99.9%",
    );
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe("Allowed downtime used up");
    const item = group.items[0]!;
    expect(item.state).toBe("failing");
    expect(resolveStoredText(item.label)).toBe("99.9% over 30 days");
    expect(resolveStoredText(item.context!)).toBe("on Checkout");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value }), f.expected])).toEqual([
      ["Up", "99.82%", "at least 99.9%"],
      ["Downtime left", "0%", "more than 0%"],
    ]);
  });

  it("names the check when the SLO measures only one", () => {
    const story = sloBreachProblemStory({ ...input, checkName: "Checkout API health" });
    expect(resolveStoredText(story.findings[0]!.items[0]!.context!)).toBe(
      "on Checkout, measured by Checkout API health",
    );
  });

  it("drops the availability fact and sentence when the window is empty", () => {
    const story = sloBreachProblemStory({ ...input, availability: null });
    expect(resolveStoredText(story.headline)).toBe(
      "SLO missed on Checkout: up less than 99.9% of the last 30 days",
    );
    expect(story.findings[0]!.items[0]!.facts).toHaveLength(1);
  });

  it("a budget with something left is the recovered, ok story", () => {
    const story = sloBreachProblemStory({ ...input, budgetRemainingPercent: 12 });
    expect(resolveStoredText(story.headline)).toBe(
      "Checkout is on target again: up 99.9% over 30 days",
    );
    expect(story.findings[0]!.items[0]!.state).toBe("ok");
  });

  it("keeps ids stable across reports and passes the platform schema", () => {
    const a = sloBreachProblemStory(input);
    const b = sloBreachProblemStory({ ...input, budgetRemainingPercent: 5, availability: 99.95 });
    expect(b.findings[0]!.id).toBe(a.findings[0]!.id);
    expect(b.findings[0]!.items[0]!.id).toBe("obj-1");
    expect(a.findings[0]!.items[0]!.id).toBe("obj-1");
    expect(() => normalizeStory({ story: a })).not.toThrow();
  });

  it("links the system (subject) and the objective (primary step)", () => {
    expect(sloBreachProblemStory(input).links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["catalog", "system", "sys-1", "subject"],
      ["slo", "objective", "obj-1", "primary"],
    ]);
  });

  it("never contains an objective or system id in a visible text", () => {
    const story = sloBreachProblemStory(input);
    const visible = [
      resolveStoredText(story.headline),
      ...story.findings.flatMap((g) => [
        resolveStoredText(g.symptom),
        ...g.items.flatMap((i) => [resolveStoredText(i.label), resolveStoredText(i.context!)]),
      ]),
      ...story.links.map((l) => resolveStoredText(l.label)),
    ].join(" | ");
    expect(visible).not.toContain("obj-1");
    expect(visible).not.toContain("sys-1");
  });

  it("the platform stores it: failing at open, ok after the budget recovers and the problem closes", async () => {
    const sim = createInMemoryProblems({ kind: sloBreachProblem });
    const publish = (budgetRemainingPercent: number) =>
      sim.handle.report(
        sloBreachProblemReport({
          objective,
          systemName: "Checkout",
          budgetRemainingPercent,
          availability: 99.82,
          evaluatedAt: sim.date(),
        }),
      );
    await publish(-5);
    await sim.advance(60_000);
    await publish(10);
    await sim.advance(60 * 60_000);
    const stories = sim.messages.map((m) => m.context.problem.story);
    expect(stories[0]!.findings[0]!.items[0]!.state).toBe("failing");
    expect(stories.at(-1)!.findings[0]!.items[0]!.state).toBe("ok");
  });
});
