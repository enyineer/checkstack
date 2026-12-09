import { describe, expect, it } from "bun:test";
import {
  createRoutes,
  IaNodes,
  type IaNodeId,
  type RouteDefinition,
} from "@checkstack/common";
import { auditIaPlacement, isSentenceCase, type IaGapKind } from "./ia-audit";
import type { FrontendPlugin, PluginRoute } from "./plugin";

function plugin({
  pluginId,
  routes,
}: {
  pluginId: string;
  routes: Array<Omit<PluginRoute, "element" | "load">>;
}): FrontendPlugin {
  return {
    metadata: { pluginId },
    routes: routes.map((route) => ({ ...route, element: null })),
  };
}

function kinds(gaps: { kind: IaGapKind }[]): IaGapKind[] {
  return gaps.map((gap) => gap.kind).toSorted();
}

const good = createRoutes(
  "incident",
  {
    overview: {
      path: "/",
      ia: { parent: IaNodes.incidents, label: "Incidents" },
      legacy: ["/incident"],
    },
    detail: {
      path: "/:incidentId",
      ia: { parentRoute: "incident.overview", label: "Incident" },
    },
  },
  { mount: "/incidents" },
);

describe("auditIaPlacement", () => {
  it("passes a well-formed plugin", () => {
    expect(
      auditIaPlacement({
        plugins: [
          plugin({
            pluginId: "incident",
            routes: [
              { route: good.routes.overview, nav: { icon: () => null } },
              { route: good.routes.detail },
            ],
          }),
        ],
      }),
    ).toEqual([]);
  });

  it("reports a route without ia", () => {
    const routes = createRoutes("thirdparty", { list: "/" });
    expect(
      kinds(
        auditIaPlacement({
          plugins: [
            plugin({ pluginId: "thirdparty", routes: [{ route: routes.routes.list }] }),
          ],
        }),
      ),
    ).toEqual(["missing-ia"]);
  });

  it("reports unknown parents and cycles", () => {
    const routes = createRoutes("thirdparty", {
      a: {
        path: "/a",
        ia: { parent: "custom-level1" as IaNodeId, label: "A" },
      },
      b: { path: "/b", ia: { parentRoute: "nope.route", label: "B" } },
      c: { path: "/c", ia: { parentRoute: "thirdparty.d", label: "C" } },
      d: { path: "/d", ia: { parentRoute: "thirdparty.c", label: "D" } },
    });
    expect(
      kinds(
        auditIaPlacement({
          plugins: [
            plugin({
              pluginId: "thirdparty",
              routes: Object.values(routes.routes).map((route) => ({ route })),
            }),
          ],
        }),
      ),
    ).toEqual([
      "parent-cycle",
      "parent-cycle",
      "unknown-parent-node",
      "unknown-parent-route",
    ]);
  });

  it("reports duplicate paths and legacy paths shadowing canonical ones across plugins", () => {
    const a = createRoutes("a", {
      x: { path: "/x", ia: { parent: IaNodes.explore, label: "X" } },
    });
    const clash: RouteDefinition = {
      id: "b.x",
      pluginId: "b",
      path: "/x",
      params: [],
      fullPath: "/a/x",
      ia: { parent: IaNodes.explore, label: "Y" },
      legacy: ["/a/x"],
    };
    const gaps = auditIaPlacement({
      plugins: [
        plugin({ pluginId: "a", routes: [{ route: a.routes.x }] }),
        plugin({ pluginId: "b", routes: [{ route: clash }] }),
      ],
    });
    expect(kinds(gaps)).toEqual([
      "duplicate-path",
      "invalid-mount",
      "legacy-shadows-canonical",
    ]);
  });

  it("reports config paths unless allowlisted", () => {
    const routes = createRoutes("thirdparty", {
      config: {
        path: "/config",
        ia: { parent: IaNodes.settingsPlatform, label: "Config" },
      },
    });
    const plugins = [
      plugin({ pluginId: "thirdparty", routes: [{ route: routes.routes.config }] }),
    ];
    expect(kinds(auditIaPlacement({ plugins }))).toEqual(["orphan-config-path"]);
    expect(
      auditIaPlacement({ plugins, configPathAllowlist: ["thirdparty.config"] }),
    ).toEqual([]);
  });

  it("reports title-case labels and a nav icon on an unlisted route", () => {
    const routes = createRoutes("thirdparty", {
      list: {
        path: "/",
        ia: { parent: IaNodes.explore, label: "Log Streams", listed: false },
      },
    });
    expect(
      kinds(
        auditIaPlacement({
          plugins: [
            plugin({
              pluginId: "thirdparty",
              routes: [{ route: routes.routes.list, nav: { icon: () => null } }],
            }),
          ],
        }),
      ),
    ).toEqual(["nav-without-listed", "not-sentence-case"]);
  });

  it("exempt routes need no label", () => {
    const routes = createRoutes("thirdparty", {
      view: { path: "/view/:slug", ia: { exempt: "public", reason: "Public" } },
    });
    expect(
      auditIaPlacement({
        plugins: [
          plugin({
            pluginId: "thirdparty",
            routes: [{ route: routes.routes.view, chrome: "none" }],
          }),
        ],
      }),
    ).toEqual([]);
  });
});

describe("settings group check", () => {
  function devTools(parent: IaNodeId) {
    const routes = createRoutes("api-docs", {
      docs: { path: "/developer", ia: { parent, label: "Developer tools" } },
    }, { mount: "/settings" });
    return [plugin({ pluginId: "api-docs", routes: [{ route: routes.routes.docs }] })];
  }
  const page = {
    pluginId: "api-docs",
    id: "developer",
    label: "Developer tools",
    group: "personal" as const,
  };

  it("accepts a page whose menu group matches its route's section", () => {
    expect(
      auditIaPlacement({
        plugins: devTools(IaNodes.settingsPersonal),
        settingsPages: [page],
      }),
    ).toEqual([]);
  });

  it("reports a page whose menu group and route section disagree", () => {
    const gaps = auditIaPlacement({
      plugins: devTools(IaNodes.settingsPlatform),
      settingsPages: [page],
    });
    expect(kinds(gaps)).toEqual(["settings-group-mismatch"]);
    expect(gaps[0]?.message).toContain("Developer tools");
  });
});

describe("isSentenceCase", () => {
  it.each([
    ["Health checks", true],
    ["Health Checks", false],
    ["SLOs", true],
    ["API and developer tools", true],
    ["GitOps", true],
    ["Kind registry", true],
    ["Script Packages", false],
    ["Assistant memory", true],
    ["Notifications (MCP)", true],
  ])("%s -> %p", (label, expected) => {
    expect(isSentenceCase({ label })).toBe(expected);
  });
});
