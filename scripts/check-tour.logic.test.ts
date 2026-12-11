import { describe, expect, it } from "bun:test";
import {
  createRoutes,
  defineAccessRule,
  definePluginMetadata,
  IaNodes,
} from "../core/common/src/index.ts";
import {
  defineContributedTourChapter,
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
} from "../core/tips-common/src/tour.ts";
import {
  createFrontendPlugin,
  type FrontendPlugin,
} from "../core/frontend-api/src/plugin.ts";
import { auditTour, extractSourceAnchors } from "./check-tour.logic.ts";
import { z } from "zod";
import { proc } from "../core/common/src/index.ts";

const metadata = definePluginMetadata({ pluginId: "demo" });
const routes = createRoutes("demo", {
  list: {
    path: "/",
    ia: { parent: IaNodes.systems, label: "Demo things", icon: "Box" },
  },
  extra: {
    path: "/extra",
    ia: { parent: IaNodes.systems, label: "Extra", icon: "Box" },
  },
  hidden: {
    path: "/hidden",
    ia: { parent: IaNodes.systems, label: "Hidden", listed: false },
  },
}, { mount: "/demo" });

const thingRead = defineAccessRule(metadata, {
  resource: "thing",
  level: "read",
  description: "r",
});

const gate = proc({
  operationType: "query",
  userType: "user",
  access: [thingRead],
  instanceAccess: { by: "global" },
  docs: { summary: "Read things" },
  ai: { exclude: "Test fixture." },
})
  .input(z.object({}))
  .output(z.object({}));

function chapterFor({ anchor }: { anchor?: string }) {
  return defineTourChapter({
    plugin: metadata,
    key: "things",
    title: "Things",
    promise: "Things.",
    order: 1,
    since: "1.0.0",
    covers: [routes.routes.list],
    levels: [
      {
        level: "view",
        gate,
        promise: "See things.",
        steps: [
          { id: "a", title: "A", text: "Look.", anchor },
          { id: "b", title: "B", text: "Look again.", route: routes.routes.list },
        ],
      },
    ],
  });
}

function pluginWith({ anchor, exempt = [] }: { anchor?: string; exempt?: never[] }): FrontendPlugin {
  return createFrontendPlugin({
    metadata,
    routes: [
      { route: routes.routes.list, element: null, gate: { signedIn: true } },
      { route: routes.routes.extra, element: null, gate: { signedIn: true } },
      { route: routes.routes.hidden, element: null, gate: { signedIn: true } },
    ],
    tour: {
      contribution: defineTourContribution({ chapters: [chapterFor({ anchor })], exempt }),
    },
  });
}

describe("auditTour", () => {
  it("flags a listed route no chapter covers, but not an unlisted one", () => {
    const gaps = auditTour({
      plugins: [pluginWith({ anchor: "nav:node:systems" })],
      sourceAnchors: [],
      exemptions: {},
    });
    expect(gaps.map((gap) => gap.message)).toEqual([
      expect.stringContaining('listed route "demo.extra"'),
    ]);
  });

  it("accepts a reasoned exemption and rejects a weak or stale one", () => {
    const base = { plugins: [pluginWith({ anchor: "nav:node:systems" })], sourceAnchors: [] };
    expect(
      auditTour({ ...base, exemptions: { "demo.extra": "A plain list with nothing to explain." } }),
    ).toEqual([]);
    expect(auditTour({ ...base, exemptions: { "demo.extra": "no" } }).map((g) => g.kind)).toContain("weak-exemption");
    expect(
      auditTour({
        ...base,
        exemptions: {
          "demo.extra": "A plain list with nothing to explain.",
          "demo.list": "Covered by a chapter already, so this is stale.",
          "demo.hidden": "Not listed in the navigation at all.",
          "demo.gone": "Names a route nobody registers any more.",
        },
      }).map((g) => g.kind),
    ).toEqual(["stale-exemption", "stale-exemption", "stale-exemption"]);
  });

  it("validates nav anchors against the IA and routes", () => {
    const audit = (anchor: string) =>
      auditTour({
        plugins: [pluginWith({ anchor })],
        sourceAnchors: [],
        exemptions: { "demo.extra": "A plain list with nothing to explain." },
      }).map((gap) => gap.kind);
    expect(audit("nav:node:systems")).toEqual([]);
    expect(audit("nav:node:nowhere")).toEqual(["unknown-anchor"]);
    expect(audit("nav:route:demo.list")).toEqual([]);
    expect(audit("nav:route:demo.hidden")).toEqual(["unknown-anchor"]);
    expect(audit("nav:settings:missing")).toEqual(["unknown-anchor"]);
  });

  it("requires component anchors to exist and be used", () => {
    const exemptions = { "demo.extra": "A plain list with nothing to explain." };
    expect(
      auditTour({ plugins: [pluginWith({ anchor: "demo:create" })], sourceAnchors: [], exemptions }).map((g) => g.kind),
    ).toEqual(["unknown-anchor"]);
    expect(
      auditTour({ plugins: [pluginWith({ anchor: "demo:create" })], sourceAnchors: ["demo:create"], exemptions }),
    ).toEqual([]);
    expect(
      auditTour({ plugins: [pluginWith({ anchor: "nav:node:systems" })], sourceAnchors: ["demo:orphan"], exemptions }).map((g) => g.kind),
    ).toEqual(["unused-anchor"]);
  });
});

describe("auditTour: contributed steps", () => {
  const platform = definePluginMetadata({ pluginId: "tips" });
  const base = defineContributedTourChapter({
    plugin: platform,
    key: "first-steps",
    title: "First steps",
    promise: "p",
    order: 1,
    since: "1.0.0",
  });
  const stepFor = ({ chapter }: { chapter: string }) =>
    defineTourStepContribution({
      chapter,
      order: 1,
      step: {
        id: "add",
        title: "Add",
        text: "Add a thing.",
        anchor: "nav:node:systems",
        gate,
      },
    });
  const pluginOf = ({
    chapters,
    steps,
  }: {
    chapters: ReturnType<typeof defineTourChapter>[];
    steps: ReturnType<typeof stepFor>[];
  }) =>
    createFrontendPlugin({
      metadata,
      routes: [
        { route: routes.routes.list, element: null, gate: { signedIn: true } },
        { route: routes.routes.extra, element: null, gate: { signedIn: true } },
        { route: routes.routes.hidden, element: null, gate: { signedIn: true } },
      ],
      tour: {
        contribution: defineTourContribution({
          chapters: [chapterFor({}), ...chapters],
          steps,
        }),
      },
    });
  const exemptions = { "demo.extra": "A plain list with nothing to explain." };
  const kinds = (plugin: FrontendPlugin) =>
    auditTour({ plugins: [plugin], sourceAnchors: [], exemptions }).map((g) => g.kind);

  it("accepts steps that join a platform chapter and checks their anchors", () => {
    expect(
      kinds(pluginOf({ chapters: [base], steps: [stepFor({ chapter: base.id })] })),
    ).toEqual([]);
  });

  it("flags a step aimed at a chapter nobody defines", () => {
    expect(
      kinds(pluginOf({ chapters: [], steps: [stepFor({ chapter: "tips.nowhere" })] })),
    ).toEqual(["orphan-step"]);
  });

  it("flags a platform chapter that no plugin contributes a step to", () => {
    expect(kinds(pluginOf({ chapters: [base], steps: [] }))).toEqual([
      "empty-contributed-chapter",
    ]);
  });
});

describe("extractSourceAnchors", () => {
  it("finds tourAnchor ids and data-tour attributes, skipping nav ones", () => {
    const source = `
      <button {...tourAnchor("demo:create")} />
      <a data-tour="demo:link" />
      <a data-tour={\`nav:node:\${id}\`} />
      <a data-tour="nav:settings:x" />
    `;
    expect(extractSourceAnchors({ source })).toEqual(["demo:create", "demo:link"]);
  });
});
