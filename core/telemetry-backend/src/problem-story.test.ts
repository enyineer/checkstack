import { describe, expect, it } from "bun:test";
import { resolveStoredText } from "@checkstack/common";
import { normalizeStory } from "@checkstack/problems-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { telemetrySourceFailingProblem } from "@checkstack/telemetry-common";
import {
  createTelemetrySourceProblemReporter,
  type TelemetrySourceProblemRow,
} from "./problems";
import { telemetrySourceProblemStory } from "./problem-story";

const input = {
  sourceId: "src-1",
  sourceName: "prod-prometheus",
  sourceTypeName: "Prometheus scrape",
  failing: true,
  consecutiveFailures: 4,
  lastError: "ECONNREFUSED",
};

describe("telemetrySourceProblemStory", () => {
  it("names the source, its type and what keeps failing", () => {
    const story = telemetrySourceProblemStory(input);
    expect(resolveStoredText(story.headline)).toBe(
      'Telemetry source "prod-prometheus" failed 4 runs in a row, so no data comes in from it',
    );
    const item = story.findings[0]!.items[0]!;
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Runs keep failing");
    expect(resolveStoredText(item.label)).toBe("prod-prometheus");
    expect(resolveStoredText(item.context!)).toBe("Prometheus scrape source");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), f.value, f.expected])).toEqual([
      ["Failed runs in a row", "4", "under 3"],
      ["Last error", "ECONNREFUSED", undefined],
    ]);
  });

  it("omits the type when its plugin is gone, never falls back to the raw type id", () => {
    const story = telemetrySourceProblemStory({ ...input, sourceTypeName: null });
    expect(story.findings[0]!.items[0]!.context).toBeUndefined();
  });

  it("the recovered edge is the ok story", () => {
    const story = telemetrySourceProblemStory({ ...input, failing: false, lastError: null });
    expect(resolveStoredText(story.headline)).toBe('Telemetry source "prod-prometheus" is running again');
    expect(story.findings[0]!.items[0]!.state).toBe("ok");
  });

  it("clips a long error to the fact cap, keeps ids stable and validates", () => {
    const a = telemetrySourceProblemStory({ ...input, lastError: "e".repeat(600) });
    const b = telemetrySourceProblemStory({ ...input, consecutiveFailures: 9 });
    expect(a.findings[0]!.items[0]!.facts[1]!.value).toHaveLength(200);
    expect(() => normalizeStory({ story: a })).not.toThrow();
    expect(b.findings[0]!.id).toBe(a.findings[0]!.id);
    expect(b.findings[0]!.items[0]!.id).toBe("src-1");
  });

  it("links the source as subject and primary step", () => {
    expect(telemetrySourceProblemStory(input).links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["telemetry", "source", "src-1", "subject"],
      ["telemetry", "source", "src-1", "primary"],
    ]);
  });

  it("shows no ids in any visible text", () => {
    const story = telemetrySourceProblemStory(input);
    const text = [
      resolveStoredText(story.headline),
      ...story.findings.flatMap((g) => g.items.map((i) => resolveStoredText(i.context!))),
      ...story.links.map((l) => resolveStoredText(l.label)),
    ].join(" | ");
    expect(text).not.toContain("src-1");
    expect(text).not.toContain("metricstream.");
  });

  it("the reporter sends it with the open and the close", async () => {
    const sim = createInMemoryProblems({ kind: telemetrySourceFailingProblem });
    const row: TelemetrySourceProblemRow = {
      id: "src-1",
      name: "prod-prometheus",
      sourceTypeId: "metricstream.prometheus",
      sourceTypeName: "Prometheus scrape",
      intervalSeconds: 120,
    };
    const reporter = createTelemetrySourceProblemReporter({
      handle: {
        report: async (report) => {
          expect(report.story).toBeDefined();
          return sim.handle.report(report);
        },
      },
      loadSource: async () => row,
      now: () => sim.date(),
    });
    await reporter({ sourceId: "src-1", condition: "failing", consecutiveFailures: 3, error: "boom" });
    await reporter({ sourceId: "src-1", condition: "recovered" });
    await sim.advance(10 * 60_000);
    const states = sim.messages.map((m) => m.context.problem.story.findings[0]!.items[0]!.state);
    expect(states[0]).toBe("failing");
    expect(states.at(-1)).toBe("ok");
  });
});
