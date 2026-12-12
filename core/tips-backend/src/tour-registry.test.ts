import { describe, expect, it, spyOn } from "bun:test";
import {
  defineResource,
  definePluginMetadata,
  type ProcedureWithMeta,
} from "@checkstack/common";
import {
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
  firstStepsChapter,
  tipsTourContribution,
  type TourContribution,
} from "@checkstack/tips-common";
import { createTourRegistry } from "./tour-registry";

const plugin = definePluginMetadata({ pluginId: "demo" });
const access = defineResource({ pluginId: "demo" }, "widget", { label: "Widget", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;
const gate: ProcedureWithMeta = {
  "~orpc": {
    meta: { userType: "user", operationType: "query", access: [access.read] },
  },
};
const step = (id: string) => ({ id, title: id, text: "Do it." });
const chapter = defineTourChapter({
  plugin,
  key: "one",
  title: "One",
  promise: "p",
  order: 1,
  since: "1",
  levels: [
    { level: "view", gate, promise: "p", steps: [step("a"), step("b")] },
  ],
});

describe("tour registry", () => {
  it("starts empty and rejects a duplicate chapter id", () => {
    const registry = createTourRegistry();
    expect(registry.chapters()).toEqual([]);
    registry.register(defineTourContribution({ chapters: [chapter] }));
    expect(registry.get("demo.one")?.title).toBe("One");
    expect(() =>
      registry.register(defineTourContribution({ chapters: [chapter] })),
    ).toThrow(/already registered/);
  });

  it("assembles First steps from steps registered in any order, and drops it with none", () => {
    const registry = createTourRegistry();
    registry.register(tipsTourContribution);
    expect(registry.get(firstStepsChapter.id)).toBeUndefined();
    registry.register(
      defineTourContribution({
        steps: [
          defineTourStepContribution({
            chapter: firstStepsChapter.id,
            order: 20,
            step: { ...step("later"), gate },
          }),
        ],
      }),
    );
    registry.register(
      defineTourContribution({
        steps: [
          defineTourStepContribution({
            chapter: firstStepsChapter.id,
            order: 10,
            step: { ...step("sooner"), gate },
          }),
        ],
      }),
    );
    expect(
      registry
        .get(firstStepsChapter.id)
        ?.levels[0]?.steps.map((entry) => entry.id),
    ).toEqual(["sooner", "later"]);
  });

  it("skips a malformed contribution with a warning instead of throwing", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const registry = createTourRegistry();
    const broken = {
      chapters: [],
      steps: [{ chapter: firstStepsChapter.id, order: 1, step: { id: "x" } }],
    } as unknown as TourContribution;
    expect(() => registry.register(broken)).not.toThrow();
    expect(() =>
      registry.register({ chapters: [] } as unknown as TourContribution),
    ).not.toThrow();
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0]?.[0])).toContain("tips.first-steps/x");
    warn.mockRestore();
  });
});
