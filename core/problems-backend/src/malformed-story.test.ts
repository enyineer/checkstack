import { describe, expect, it } from "bun:test";
import { fixtureHealthKind, fixtureStory } from "@checkstack/problems-common/testing";
import { createProblemsRegistry } from "./registry";
import { createProblemsService, type ProblemsRuntime } from "./service";

describe("a problem with a malformed story", () => {
  it("is still reported, without the story, and the log names the kind", async () => {
    const reports: Array<{ story?: unknown }> = [];
    const warnings: string[] = [];
    const registry = createProblemsRegistry();
    const service = createProblemsService({ registry });
    registry.addKind({
      kind: fixtureHealthKind,
      pluginId: fixtureHealthKind.ownerPluginId,
      registration: {},
    });
    const stored = new Error("stored");
    service.attachRuntime({
      now: () => new Date(0),
      logger: { warn: (message: string) => void warnings.push(message), debug: () => {} },
      store: {
        applyReport: async ({ report }: { report: { story?: unknown } }) => {
          reports.push(report);
          throw stored;
        },
      },
    } as unknown as ProblemsRuntime);

    const story = fixtureStory();
    const group = { id: "g", symptom: story.headline, items: [] };
    await expect(
      service.kindHandle(fixtureHealthKind, {}).report({
        condition: "bad",
        severity: "error",
        key: { systemId: "sys-1", environmentId: null },
        title: "Check failing",
        evidence: { failingChecks: ["http"] },
        observedAt: new Date(0),
        story: { ...story, findings: [group, group] },
      }),
    ).rejects.toBe(stored);

    expect(reports).toHaveLength(1);
    expect(reports[0]?.story).toBeUndefined();
    expect(warnings.join()).toContain(fixtureHealthKind.id);
  });
});
