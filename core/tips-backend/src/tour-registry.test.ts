import { describe, expect, it, spyOn } from "bun:test";
import {
  defineResource,
  definePluginMetadata,
  type ProcedureWithMeta, testPluginMetadata } from "@checkstack/common";
import {
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
  firstStepsChapter,
  tipsTourContribution,
  type TourContribution,
} from "@checkstack/tips-common";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createTourRegistry } from "./tour-registry";

const plugin = definePluginMetadata(testPluginMetadata({ pluginId: "demo" }));
const tips = definePluginMetadata(testPluginMetadata({ pluginId: "tips" }));
const access = defineResource({ plugin: { pluginId: "demo" }, id: "widget", label: "Widget", labelPlural: "Widgets", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;
const gate: ProcedureWithMeta = {
  "~orpc": {
    meta: { userType: "user", operationType: "query", access: [access.read] },
  },
};
const step = (id: string) => ({ id, title: id, text: "Do it." });
const chapter = defineTourChapter({
  plugin,
  id: "one",
  label: "One",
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
    registry.register({
      owner: plugin,
      contribution: defineTourContribution({ chapters: [chapter] }),
    });
    expect(registry.get("demo.one")?.label).toBe("One");
    expect(() =>
      registry.register({
        owner: plugin,
        contribution: defineTourContribution({ chapters: [chapter] }),
      }),
    ).toThrow(/Duplicate tips\.tourChapter "demo\.one"/);
  });

  it("assembles First steps from steps registered in any order, and drops it with none", () => {
    const registry = createTourRegistry();
    registry.register({ owner: tips, contribution: tipsTourContribution });
    expect(registry.get(firstStepsChapter.id)).toBeUndefined();
    registry.register({
      owner: plugin,
      contribution: defineTourContribution({
        steps: [
          defineTourStepContribution({
            chapter: firstStepsChapter.id,
            order: 20,
            step: { ...step("later"), gate },
          }),
        ],
      }),
    });
    registry.register({
      owner: plugin,
      contribution: defineTourContribution({
        steps: [
          defineTourStepContribution({
            chapter: firstStepsChapter.id,
            order: 10,
            step: { ...step("sooner"), gate },
          }),
        ],
      }),
    });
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
    expect(() => registry.register({ owner: plugin, contribution: broken })).not.toThrow();
    expect(() =>
      registry.register({
        owner: plugin,
        contribution: { chapters: [] } as unknown as TourContribution,
      }),
    ).not.toThrow();
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0]?.[0])).toContain("tips.first-steps/x");
    warn.mockRestore();
  });

  it("rejects a chapter defined in another plugin's namespace", () => {
    const registry = createTourRegistry();
    expect(() =>
      registry.register({
        owner: definePluginMetadata(testPluginMetadata({ pluginId: "intruder" })),
        contribution: defineTourContribution({ chapters: [chapter] }),
      }),
    ).toThrow(/intruder.*demo/);
    // The platform may register on behalf of a named plugin it cannot depend on.
    expect(() =>
      registry.register({
        owner: tips,
        contribution: defineTourContribution({ chapters: [chapter] }),
        allowedNamespaces: ["demo"],
      }),
    ).not.toThrow();
  });

  it("drops an uninstalled plugin's chapters and steps, leaving others", () => {
    const registry = createTourRegistry();
    const gone = definePluginMetadata(testPluginMetadata({ pluginId: "tour-uninstalled" }));
    const goneChapter = defineTourChapter({
      plugin: gone,
      id: "one",
      label: "Gone",
      promise: "p",
      order: 2,
      since: "1",
      levels: [{ level: "view", gate, promise: "p", steps: [step("a"), step("b")] }],
    });
    registry.register({ owner: tips, contribution: tipsTourContribution });
    registry.register({
      owner: gone,
      contribution: defineTourContribution({
        chapters: [goneChapter],
        steps: [
          defineTourStepContribution({
            chapter: firstStepsChapter.id,
            order: 1,
            step: { ...step("gone-step"), gate },
          }),
        ],
      }),
    });
    registry.register({ owner: plugin, contribution: defineTourContribution({ chapters: [chapter] }) });
    expect(registry.get(firstStepsChapter.id)).toBeDefined();

    unregisterAllRegistriesByOwner({ pluginId: gone.pluginId });

    expect(registry.get(goneChapter.id)).toBeUndefined();
    expect(registry.get("demo.one")).toBeDefined();
    // The only contributed step left with its plugin, so First steps vanishes.
    expect(registry.get(firstStepsChapter.id)).toBeUndefined();
  });

  it("places a chapter next to its anchor whatever the numeric order says", () => {
    const registry = createTourRegistry();
    const other = definePluginMetadata(testPluginMetadata({ pluginId: "other" }));
    const late = defineTourChapter({
      plugin: other,
      id: "late",
      label: "Late",
      promise: "p",
      order: 99,
      after: chapter.id,
      since: "1",
      levels: [{ level: "view", gate, promise: "p", steps: [step("a"), step("b")] }],
    });
    registry.register({ owner: other, contribution: defineTourContribution({ chapters: [late] }) });
    registry.register({ owner: plugin, contribution: defineTourContribution({ chapters: [chapter] }) });
    expect(registry.chapters().map((c) => c.id)).toEqual(["demo.one", "other.late"]);
  });
});
