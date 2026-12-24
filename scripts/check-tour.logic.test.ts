import { testPluginMetadata } from "../core/common/src/plugin-metadata.ts";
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
  type TourExemption,
} from "../core/tips-common/src/tour.ts";
import {
  createFrontendPlugin,
  extensionScope,
  type FrontendPlugin,
} from "../core/frontend-api/src/plugin.ts";
import { defineTourChapters } from "../core/tips-common/src/tour-slot.ts";
import { anchorRevealProblem, auditTour, extractSourceAnchors } from "./check-tour.logic.ts";
import { z } from "zod";
import { proc } from "../core/common/src/index.ts";

const metadata = definePluginMetadata(testPluginMetadata({ pluginId: "demo" }));
const routes = createRoutes({
  plugin: { pluginId: "demo" },
  mount: "/demo",
  routes: {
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
    prefs: {
      path: "/prefs",
      ia: { parent: IaNodes.settingsPersonal, label: "Demo preferences", icon: "Box" },
    },
  },
});

const thingRead = defineAccessRule({
  plugin: metadata, label: "Thing", labelPlural: "Things",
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

function chapterFor({ anchor, text = "Look." }: { anchor?: string; text?: string }) {
  return defineTourChapter({
    plugin: metadata,
    id: "things",
    label: "Things",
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
          { id: "a", title: "A", text, anchor },
          { id: "b", title: "B", text: "Look again.", route: routes.routes.list },
        ],
      },
    ],
  });
}

const EXTRA_EXEMPT: TourExemption[] = [
  { route: routes.routes.extra, reason: "A plain list with nothing to explain." },
];

function pluginWith({
  anchor,
  text,
  exempt = EXTRA_EXEMPT,
}: {
  anchor?: string;
  text?: string;
  exempt?: TourExemption[];
}): FrontendPlugin {
  return createFrontendPlugin({
    metadata,
    routes: [
      { route: routes.routes.list, element: null, gate: { signedIn: true } },
      { route: routes.routes.extra, element: null, gate: { signedIn: true } },
      { route: routes.routes.hidden, element: null, gate: { signedIn: true } },
      { route: routes.routes.prefs, element: null, gate: { signedIn: true } },
    ],
    extensions: [
      defineTourChapters({
        scope: extensionScope({ plugin: metadata }),
        contribution: defineTourContribution({
          chapters: [chapterFor({ anchor, text })],
          exempt,
        }),
      }),
    ],
  });
}

describe("auditTour", () => {
  it("flags a listed workspace route no chapter covers, but not an unlisted or settings one", () => {
    const gaps = auditTour({
      plugins: [pluginWith({ anchor: "nav:node:systems", exempt: [] })],
      sourceAnchors: [],
    });
    expect(gaps.map((gap) => gap.message)).toEqual([
      expect.stringContaining('listed route "demo.extra"'),
    ]);
  });

  it("accepts an owner's exemption and rejects a stale one", () => {
    const audit = (exempt: TourExemption[]) =>
      auditTour({
        plugins: [pluginWith({ anchor: "nav:node:systems", exempt })],
        sourceAnchors: [],
      }).map((gap) => gap.kind);
    expect(audit(EXTRA_EXEMPT)).toEqual([]);
    expect(
      audit([
        ...EXTRA_EXEMPT,
        { route: routes.routes.list, reason: "Covered by a chapter already, so this is stale." },
        { route: routes.routes.hidden, reason: "Not listed in the navigation at all." },
        { route: routes.routes.prefs, reason: "A settings page needs no exemption." },
      ]),
    ).toEqual(["stale-exemption", "stale-exemption", "stale-exemption"]);
  });

  it("validates nav anchors against the IA and routes", () => {
    const audit = (anchor: string) =>
      auditTour({
        plugins: [pluginWith({ anchor })],
        sourceAnchors: [],
      }).map((gap) => gap.kind);
    expect(audit("nav:node:systems")).toEqual([]);
    expect(audit("nav:node:nowhere")).toEqual(["unknown-anchor"]);
    expect(audit("nav:route:demo.list")).toEqual([]);
    expect(audit("nav:route:demo.hidden")).toEqual(["unknown-anchor"]);
    expect(audit("nav:settings:missing")).toEqual(["unknown-anchor"]);
  });

  it("refuses the page a level-1 entry opens: it has no entry of its own (LATE-2)", () => {
    const { landing } = createRoutes({
      plugin: { pluginId: "demo" },
      mount: "/systems",
      routes: {
        landing: {
          path: "/",
          ia: { parent: IaNodes.systems, label: "Systems", icon: "Box" },
        },
      },
    }).routes;
    const base = pluginWith({ anchor: "nav:route:demo.landing" });
    const gaps = auditTour({
      plugins: [
        {
          ...base,
          routes: [
            ...(base.routes ?? []),
            { route: landing, element: null, gate: { signedIn: true } },
          ],
        },
      ],
      sourceAnchors: [],
    });
    expect(gaps.map((gap) => gap.message)).toEqual([
      expect.stringContaining('listed route "demo.landing"'),
      expect.stringContaining("use navAnchor(IaNodes.systems)"),
    ]);
  });

  it("refuses a sidebar anchor for a step about the top bar (LATE-12)", () => {
    const gaps = (anchor: string) =>
      auditTour({
        plugins: [pluginWith({ anchor, text: "The bell in the top bar." })],
        sourceAnchors: anchor.startsWith("nav:") ? [] : [anchor],
      }).map((gap) => gap.kind);
    expect(gaps("nav:node:settings")).toEqual(["wrong-anchor"]);
    expect(gaps("demo.bell")).toEqual([]);
  });

  it("every sidebar anchor can be revealed on a narrow screen; Settings pages cannot", () => {
    expect(anchorRevealProblem({ anchor: "nav:node:systems" })).toBeUndefined();
    expect(anchorRevealProblem({ anchor: "nav:route:demo.list" })).toBeUndefined();
    expect(anchorRevealProblem({ anchor: "nav:settings:auth.users" })).toContain(
      "Settings navigation",
    );
    expect(anchorRevealProblem({ anchor: "nav:bogus:x" })).toContain("no way to reveal");
  });

  it("requires component anchors to exist and be used", () => {
    expect(
      auditTour({ plugins: [pluginWith({ anchor: "demo:create" })], sourceAnchors: [] }).map((g) => g.kind),
    ).toEqual(["unknown-anchor"]);
    expect(
      auditTour({ plugins: [pluginWith({ anchor: "demo:create" })], sourceAnchors: ["demo:create"] }),
    ).toEqual([]);
    expect(
      auditTour({ plugins: [pluginWith({ anchor: "nav:node:systems" })], sourceAnchors: ["demo:orphan"] }).map((g) => g.kind),
    ).toEqual(["unused-anchor"]);
  });
});

describe("auditTour: contributed steps", () => {
  const platform = definePluginMetadata(testPluginMetadata({ pluginId: "tips" }));
  const base = defineContributedTourChapter({
    plugin: platform,
    id: "first-steps",
    label: "First steps",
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
      extensions: [
        defineTourChapters({
          scope: extensionScope({ plugin: metadata }),
          contribution: defineTourContribution({
            chapters: [chapterFor({}), ...chapters],
            steps,
            exempt: EXTRA_EXEMPT,
          }),
        }),
      ],
    });
  const kinds = (plugin: FrontendPlugin) =>
    auditTour({ plugins: [plugin], sourceAnchors: [] }).map((g) => g.kind);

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
