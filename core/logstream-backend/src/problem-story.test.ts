import { describe, expect, it } from "bun:test";
import { measuredValueText, resolveStoredText } from "@checkstack/common";
import { normalizeStory } from "@checkstack/problems-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { logErrorSpikeProblem } from "@checkstack/logstream-common";
import { logSpikeProblemReport } from "./problems";
import { logSpikeProblemStory } from "./problem-story";

const input = {
  streamId: "stream-1",
  streamName: "payments",
  errorFatalCount: 320,
  threshold: 40,
  trailingAvgPerMinute: 12.34,
  linkedSystemIds: ["sys-1", "sys-2"],
};

describe("logSpikeProblemStory", () => {
  it("names the stream, the spike and the usual rate", () => {
    const story = logSpikeProblemStory(input);
    expect(resolveStoredText(story.headline)).toBe(
      "Log stream “payments” logged 320 error lines in one minute, far more than its usual 12.3 a minute",
    );
    const item = story.findings[0]!.items[0]!;
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("More error lines than usual");
    expect(resolveStoredText(item.label)).toBe("Error and fatal lines");
    expect(resolveStoredText(item.context!)).toBe("in payments");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value }), f.expected])).toEqual([
      ["In the spiking minute", "320", "under 40"],
      ["Usual per minute", "12.3", undefined],
    ]);
  });

  it("keeps ids stable across two spikes and passes the platform schema", () => {
    const a = logSpikeProblemStory(input);
    const b = logSpikeProblemStory({ ...input, errorFatalCount: 500 });
    expect(b.findings.map((g) => g.id)).toEqual(a.findings.map((g) => g.id));
    expect(b.findings[0]!.items.map((i) => i.id)).toEqual(a.findings[0]!.items.map((i) => i.id));
    expect(() => normalizeStory({ story: a })).not.toThrow();
  });

  it("links the stream (subject and primary step) and the linked systems", () => {
    expect(logSpikeProblemStory(input).links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["logstream", "stream", "stream-1", "subject"],
      ["logstream", "stream", "stream-1", "primary"],
      ["catalog", "system", "sys-1", "related"],
      ["catalog", "system", "sys-2", "related"],
    ]);
  });

  it("shows no ids in any visible text", () => {
    const story = logSpikeProblemStory(input);
    const visible = [
      resolveStoredText(story.headline),
      ...story.findings.flatMap((g) => [
        resolveStoredText(g.symptom),
        ...g.items.flatMap((i) => [resolveStoredText(i.label), resolveStoredText(i.context!)]),
      ]),
      ...story.links.map((l) => resolveStoredText(l.label)),
    ].join(" | ");
    expect(visible).not.toContain("stream-1");
    expect(visible).not.toContain("sys-1");
  });

  it("is stored by the platform on every spike report", async () => {
    const sim = createInMemoryProblems({ kind: logErrorSpikeProblem });
    const report = logSpikeProblemReport({
      event: {
        streamId: "stream-1",
        type: "spike",
        ts: sim.date(),
        detail: {
          errorFatalCount: 320,
          threshold: 40,
          trailingAvgPerMinute: 12,
          minuteStart: sim.date().toISOString(),
        },
      },
      stream: { name: "payments", environmentId: null },
      linkedSystemIds: [],
    })!;
    await sim.handle.report(report);
    expect(report.story).toBeDefined();
    expect(resolveStoredText(report.story!.headline)).toContain("Log stream “payments” logged 320 error lines");
  });
});
