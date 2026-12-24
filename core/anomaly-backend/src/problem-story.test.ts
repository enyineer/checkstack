import { describe, expect, it } from "bun:test";
import { measuredValueText, resolveStoredText } from "@checkstack/common";
import { normalizeStory } from "@checkstack/problems-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { metricAnomalyProblem } from "@checkstack/anomaly-common";
import { anomalyProblemReport } from "./problems";
import { anomalyProblemStory, type AnomalyStoryInput } from "./problem-story";

const FIELD = "collectors.healthcheck-http.request.responseTimeMs";
const base: AnomalyStoryInput = {
  anomalyKind: "spike",
  systemId: "sys-1",
  systemName: "Payments API",
  fieldPath: FIELD,
  observedValue: 250,
  baselineMean: 100,
  projectedChange: null,
  outcome: "bad",
};

const texts = (story: ReturnType<typeof anomalyProblemStory>) => [
  resolveStoredText(story.headline),
  ...story.findings.flatMap((g) => [
    resolveStoredText(g.symptom),
    ...g.items.flatMap((i) => [
      resolveStoredText(i.label),
      ...(i.context ? [resolveStoredText(i.context)] : []),
      ...i.facts.map((f) => resolveStoredText(f.field)),
    ]),
  ]),
  ...story.links.map((l) => resolveStoredText(l.label)),
];

describe("anomalyProblemStory", () => {
  it("says what is above normal, in the metric's human name, with units", () => {
    const story = anomalyProblemStory(base);
    expect(resolveStoredText(story.headline)).toBe(
      "Response time on Payments API is above normal (250 ms, usually 100 ms)",
    );
    const item = story.findings[0]!.items[0]!;
    expect(item.state).toBe("failing");
    expect(resolveStoredText(item.label)).toBe("Response time");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value })])).toEqual([
      ["Now", "250 ms"],
      ["Usually", "100 ms"],
    ]);
  });

  it("words a drift down with its projected change", () => {
    const story = anomalyProblemStory({
      ...base,
      anomalyKind: "drift",
      observedValue: 80,
      baselineMean: 100,
      projectedChange: -12.345,
    });
    expect(resolveStoredText(story.headline)).toBe(
      "Response time on Payments API is drifting down (now 80 ms, usually 100 ms)",
    );
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Trending away from normal");
    expect(measuredValueText({ value: story.findings[0]!.items[0]!.facts.at(-1)!.value })).toBe("-12.35 ms");
  });

  it("closing and accepting edges mark the item ok with their own headline", () => {
    const recovered = anomalyProblemStory({ ...base, outcome: "recovered" });
    expect(resolveStoredText(recovered.headline)).toBe("Response time on Payments API is back to normal");
    expect(recovered.findings[0]!.items[0]!.state).toBe("ok");
    const accepted = anomalyProblemStory({ ...base, outcome: "accepted" });
    expect(resolveStoredText(accepted.headline)).toBe(
      "The new level of Response time on Payments API was accepted as normal",
    );
  });

  it("keeps group and item ids stable across reports and validates against the platform schema", () => {
    const first = anomalyProblemStory(base);
    const second = anomalyProblemStory({ ...base, observedValue: 400, outcome: "recovered" });
    expect(second.findings.map((g) => g.id)).toEqual(first.findings.map((g) => g.id));
    expect(second.findings[0]!.items.map((i) => i.id)).toEqual(first.findings[0]!.items.map((i) => i.id));
    expect(() => normalizeStory({ story: first })).not.toThrow();
  });

  it("links the system as subject and the anomalies of that system as the primary step", () => {
    const { links } = anomalyProblemStory(base);
    expect(links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["catalog", "system", "sys-1", "subject"],
      ["anomaly", "system-anomalies", "sys-1", "primary"],
    ]);
  });

  it("never puts the raw field path or a plugin id in any label", () => {
    const all = texts(anomalyProblemStory(base)).join(" | ");
    expect(all).not.toContain("collectors.");
    expect(all).not.toContain("healthcheck-http");
  });

  it("is stored by the platform: failing while open, ok once closed, same item ids", async () => {
    const sim = createInMemoryProblems({ kind: metricAnomalyProblem });
    const report = (edge: "confirmed" | "recovered") =>
      sim.handle.report(
        anomalyProblemReport({
          edge,
          anomalyKind: "spike",
          systemId: "sys-1",
          systemName: "Payments API",
          environmentId: null,
          configurationId: "cfg-1",
          fieldPath: FIELD,
          observedValue: 250,
          baselineMean: 100,
          startedAt: sim.date(),
          observedAt: sim.date(),
        }),
      );
    await report("confirmed");
    await report("recovered");
    await sim.advance(10 * 60_000);
    const stories = sim.messages.map((m) => m.context.problem.story);
    const opened = stories[0]!;
    const closed = stories.at(-1)!;
    expect(opened.findings[0]!.items[0]!.state).toBe("failing");
    expect(closed.findings[0]!.items[0]!.state).toBe("ok");
    expect(closed.findings[0]!.items[0]!.id).toBe(opened.findings[0]!.items[0]!.id);
    expect(resolveStoredText(closed.headline)).toContain("back to normal");
  });
});
