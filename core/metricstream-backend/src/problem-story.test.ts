import { describe, expect, it } from "bun:test";
import { measuredValueText, resolveStoredText } from "@checkstack/common";
import { normalizeStory } from "@checkstack/problems-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { metricScrapeFailingProblem } from "@checkstack/metricstream-common";
import { scrapeProblemReport } from "./problems";
import { scrapeProblemStory } from "./problem-story";
import type { ScrapeHealthEvent } from "./sources/prometheus/source-type";

const input = {
  streamId: "stream-1",
  streamName: "Node metrics",
  sourceId: "src-1",
  sourceName: "node-exporter",
  failing: true,
  consecutiveFailures: 5,
  lastError: "HTTP 503",
  systemIds: ["sys-1"],
};

const visibleText = (story: ReturnType<typeof scrapeProblemStory>) =>
  [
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
  ].join(" | ");

describe("scrapeProblemStory", () => {
  it("names the scrape target and the stream that is blind", () => {
    const story = scrapeProblemStory(input);
    expect(resolveStoredText(story.headline)).toBe(
      "Scrape target “node-exporter” failed 5 times in a row, so metric stream “Node metrics” gets no data",
    );
    const item = story.findings[0]!.items[0]!;
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Scrape target is failing");
    expect(resolveStoredText(item.label)).toBe("node-exporter");
    expect(resolveStoredText(item.context!)).toBe("feeds Node metrics");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value })])).toEqual([
      ["Failed scrapes in a row", "5"],
      ["Last error", "HTTP 503"],
    ]);
  });

  it("the recovered edge is the ok story", () => {
    const story = scrapeProblemStory({ ...input, failing: false, lastError: null });
    expect(resolveStoredText(story.headline)).toBe(
      "Scrape target “node-exporter” is scraping again, so metric stream “Node metrics” gets data",
    );
    expect(story.findings[0]!.items[0]!.state).toBe("ok");
    expect(story.findings[0]!.items[0]!.facts).toHaveLength(1);
  });

  it("clips a long error to the platform's fact cap, so the story still validates", () => {
    const story = scrapeProblemStory({ ...input, lastError: "x".repeat(500) });
    const fact = story.findings[0]!.items[0]!.facts[1]!;
    expect(fact.value).toHaveLength(200);
    expect(() => normalizeStory({ story })).not.toThrow();
  });

  it("keeps ids stable across reports (the source id is the item id)", () => {
    const a = scrapeProblemStory(input);
    const b = scrapeProblemStory({ ...input, consecutiveFailures: 9 });
    expect(b.findings[0]!.id).toBe(a.findings[0]!.id);
    expect(b.findings[0]!.items[0]!.id).toBe(a.findings[0]!.items[0]!.id);
  });

  it("links the stream, its scrape source and the linked systems", () => {
    expect(scrapeProblemStory(input).links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["metricstream", "stream", "stream-1", "subject"],
      ["metricstream", "stream", "stream-1", "primary"],
      ["telemetry", "source", "src-1", "related"],
      ["catalog", "system", "sys-1", "related"],
    ]);
  });

  it("shows no ids in any visible text", () => {
    const text = visibleText(scrapeProblemStory(input));
    for (const id of ["stream-1", "src-1", "sys-1"]) expect(text).not.toContain(id);
  });

  it("is stored by the platform with the report", async () => {
    const sim = createInMemoryProblems({ kind: metricScrapeFailingProblem });
    const event: ScrapeHealthEvent = {
      condition: "failing",
      streamId: "stream-1",
      sourceId: "src-1",
      sourceName: "node-exporter",
      consecutiveFailures: 3,
      error: "HTTP 503",
      at: sim.date(),
    };
    const report = scrapeProblemReport({
      event,
      stream: { name: "Node metrics", environmentId: null },
      systemIds: [],
    });
    await sim.handle.report(report);
    expect(report.story).toBeDefined();
    expect(resolveStoredText(report.story!.headline)).toContain("“node-exporter” failed 3 times");
  });
});
