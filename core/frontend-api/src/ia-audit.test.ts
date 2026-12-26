import { describe, expect, it } from "bun:test";
import {
  createRoutes,
  IaNodes,
  PUBLIC_GATE,
  defineMessages,
  defineSettingsPage,
  type IaNodeId,
  type RouteDefinition, testPluginMetadata, defineSettingsSection } from "@checkstack/common";
import { auditIaPlacement, isSentenceCase, type IaGapKind } from "./ia-audit";
import type { FrontendPlugin, PluginRoute } from "./plugin";

function plugin({
  pluginId,
  routes,
}: {
  pluginId: string;
  routes: Array<{ route: RouteDefinition; chrome?: PluginRoute["chrome"] }>;
}): FrontendPlugin {
  return {
    metadata: testPluginMetadata({ pluginId }),
    routes: routes.map(({ route, chrome }): PluginRoute => ({
      route,
      gate: PUBLIC_GATE,
      element: null,
      ...(chrome === undefined ? {} : { chrome }),
    })),
  };
}

function kinds(gaps: { kind: IaGapKind }[]): IaGapKind[] {
  return gaps.map((gap) => gap.kind).toSorted();
}

const good = createRoutes({
  plugin: { pluginId: "incident" },
  mount: "/incidents",
  routes: {
    overview: {
      path: "/",
      ia: { parent: IaNodes.incidents, label: "Incidents", icon: "CircleExclamationPoint" },
      legacy: ["/incident"],
    },
    detail: {
      path: "/:incidentId",
      ia: { parentRoute: "overview", label: "Incident" },
    },
  },
});

describe("auditIaPlacement", () => {
  it("passes a well-formed plugin", () => {
    expect(
      auditIaPlacement({
        plugins: [
          plugin({
            pluginId: "incident",
            routes: [{ route: good.routes.overview }, { route: good.routes.detail }],
          }),
        ],
      }),
    ).toEqual([]);
  });

  it("reports a page whose breadcrumb and sidebar name different areas", () => {
    // Regression: the inbox and a team's channel pages said "Settings" in the
    // breadcrumb while the app's own sidebar stood beside them.
    const audit = ({ mount, parent }: { mount: "/demo" | "/settings/demo"; parent: IaNodeId }) => {
      const { routes } = createRoutes({
        plugin: { pluginId: "demo" },
        mount,
        routes: {
          home: { path: "/", ia: { parent, label: "Demo", listed: false } },
          edit: { path: "/:id", ia: { parentRoute: "home", label: "Edit demo" } },
        },
      });
      return auditIaPlacement({
        plugins: [
          plugin({ pluginId: "demo", routes: [{ route: routes.home }, { route: routes.edit }] }),
        ],
      })
        .filter((gap) => gap.kind === "sidebar-area-mismatch")
        .map((gap) => gap.routeId);
    };
    expect(audit({ mount: "/demo", parent: IaNodes.settingsPersonal })).toEqual(["demo.home", "demo.edit"]);
    expect(audit({ mount: "/settings/demo", parent: IaNodes.home })).toEqual(["demo.home", "demo.edit"]);
    expect(audit({ mount: "/demo", parent: IaNodes.home })).toEqual([]);
    expect(audit({ mount: "/settings/demo", parent: IaNodes.settingsPersonal })).toEqual([]);
  });

  it("reports unknown parents and cycles", () => {
    // Hand-built definitions: the types refuse these placements in createRoutes.
    const make = ({
      key,
      ia,
    }: {
      key: string;
      ia: RouteDefinition["ia"];
    }): RouteDefinition => ({
      id: `thirdparty.${key}`,
      pluginId: "thirdparty",
      path: `/${key}`,
      params: [],
      fullPath: `/thirdparty/${key}`,
      ia,
    });
    const routes = [
      make({
        key: "a",
        ia: {
          parent: "custom-level1" as IaNodeId,
          label: "A",
          icon: "Boxes",
        },
      }),
      make({ key: "b", ia: { parentRoute: "nope.route", label: "B" } }),
      make({ key: "c", ia: { parentRoute: "thirdparty.d", label: "C" } }),
      make({ key: "d", ia: { parentRoute: "thirdparty.c", label: "D" } }),
    ];
    expect(
      kinds(
        auditIaPlacement({
          plugins: [
            plugin({
              pluginId: "thirdparty",
              routes: routes.map((route) => ({ route })),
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

  it("accepts a parent route registered outside the audited set only when declared external", () => {
    const route: RouteDefinition = {
      id: "thirdparty.child",
      pluginId: "thirdparty",
      path: "/child",
      params: [],
      fullPath: "/thirdparty/child",
      ia: { parentRoute: "host.page", label: "Child" },
    };
    const audit = ({ externalRouteIds }: { externalRouteIds?: string[] }) =>
      kinds(
        auditIaPlacement({
          plugins: [
            plugin({ pluginId: "thirdparty", routes: [{ route }] }),
          ],
          externalRouteIds,
        }),
      );
    expect(audit({})).toEqual(["unknown-parent-route"]);
    expect(audit({ externalRouteIds: ["host.page"] })).toEqual([]);
  });

  it("reports duplicate paths and legacy paths shadowing canonical ones across plugins", () => {
    const a = createRoutes({
      plugin: { pluginId: "a" },
      routes: {
        x: {
          path: "/x",
          ia: { parent: IaNodes.explore, label: "X", icon: "Compass" },
        },
      },
    });
    const clash: RouteDefinition = {
      id: "b.x",
      pluginId: "b",
      path: "/x",
      params: [],
      fullPath: "/a/x",
      ia: { parent: IaNodes.explore, label: "Y", icon: "Compass" },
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

  it("reports config paths", () => {
    const routes = createRoutes({
      plugin: { pluginId: "thirdparty" },
      routes: {
        config: {
          path: "/config",
          ia: {
            parent: IaNodes.explore,
            label: "Config",
            icon: "Settings",
          },
        },
      },
    });
    const plugins = [
      plugin({ pluginId: "thirdparty", routes: [{ route: routes.routes.config }] }),
    ];
    expect(kinds(auditIaPlacement({ plugins }))).toEqual(["orphan-config-path"]);
  });

  it("reports title-case labels", () => {
    const routes = createRoutes({
      plugin: { pluginId: "thirdparty" },
      routes: {
        list: {
          path: "/",
          ia: { parent: IaNodes.explore, label: "Log Streams", listed: false },
        },
      },
    });
    expect(
      kinds(
        auditIaPlacement({
          plugins: [
            plugin({
              pluginId: "thirdparty",
              routes: [{ route: routes.routes.list }],
            }),
          ],
        }),
      ),
    ).toEqual(["not-sentence-case"]);
  });

  it("exempt routes need no label", () => {
    const routes = createRoutes({
      plugin: { pluginId: "thirdparty" },
      routes: {
        view: { path: "/view/:slug", ia: { exempt: "public", reason: "Public" } },
      },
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

  it("audits the routes synthesized from a settings page like any other", () => {
    const page = defineSettingsPage({
      pluginId: "api-docs",
      id: "developer",
      group: "personal",
      label: "Developer Tools",
      description: "d",
      icon: "Code",
      sections: [{ id: "docs", label: "Docs", gate: { signedIn: true } }],
    });
    const gaps = auditIaPlacement({
      plugins: [
        {
          metadata: testPluginMetadata({ pluginId: "api-docs" }),
          settings: { pages: [{ descriptor: page, load: async () => ({ default: () => null }) }] },
        },
      ],
    });
    // The page route and its synthesized `:section` route share the label.
    expect(kinds(gaps)).toEqual(["not-sentence-case", "not-sentence-case"]);
  });

  it("rejects a hand-written listed route under a settings node", () => {
    // Regression: the plugin scaffold placed its page under Settings >
    // Platform by route; the settings area lists descriptors only, so the
    // page had no entry anywhere.
    const handWritten = createRoutes({
      plugin: { pluginId: "widget" },
      routes: {
        home: {
          path: "/",
          ia: { parent: IaNodes.settingsPlatform, label: "Widget", icon: "Boxes" },
        },
        inbox: {
          path: "/inbox",
          // Unlisted: a page reached from elsewhere, not a settings entry.
          ia: { parent: IaNodes.settingsPersonal, label: "Widget inbox", listed: false },
        },
      },
    });
    const gaps = auditIaPlacement({
      plugins: [
        plugin({
          pluginId: "widget",
          routes: [
            { route: handWritten.routes.home },
            { route: handWritten.routes.inbox },
          ],
        }),
      ],
    });
    expect(gaps.map((gap) => [gap.routeId, gap.kind])).toEqual([
      ["widget.home", "settings-page-not-descriptor"],
      // Neither address is under /settings, so no settings sidebar either.
      ["widget.home", "sidebar-area-mismatch"],
      ["widget.inbox", "sidebar-area-mismatch"],
    ]);
    expect(gaps[0]!.message).toContain("defineSettingsPage");
  });
});

describe("isSentenceCase", () => {
  it.each([
    ["Health checks", true],
    ["Health Checks", false],
    ["SLOs", true],
    ["API and developer tools", true],
    ["GitOps", true],
    ["GitOps file reference", true],
    ["Script Packages", false],
    ["Assistant memory", true],
    ["Notifications (MCP)", true],
  ])("%s -> %p", (label, expected) => {
    expect(isSentenceCase({ label })).toBe(expected);
  });
});

describe("auditIaPlacement with message refs", () => {
  const messages = defineMessages({
    plugin: { pluginId: "demo" },
    messages: { good: "Health checks", bad: "Health Checks", empty: "" },
  });
  const refRoutes = createRoutes({
    plugin: { pluginId: "demo" },
    mount: "/demo",
    routes: {
      good: {
        path: "/",
        ia: { parent: IaNodes.monitors, label: messages.good, icon: "Activity" },
      },
      bad: {
        path: "/bad",
        ia: { parent: IaNodes.monitors, label: messages.bad, icon: "Activity" },
      },
      empty: {
        path: "/empty",
        ia: { parent: IaNodes.monitors, label: messages.empty, icon: "Activity" },
      },
    },
  });

  it("checks the English default of a message ref for sentence case", () => {
    const gaps = auditIaPlacement({
      plugins: [
        plugin({
          pluginId: "demo",
          routes: [
            { route: refRoutes.routes.good },
            { route: refRoutes.routes.bad },
            { route: refRoutes.routes.empty },
          ],
        }),
      ],
    });
    const byRoute = Object.fromEntries(gaps.map((gap) => [gap.routeId, gap]));
    expect(byRoute["demo.good"]).toBeUndefined();
    expect(byRoute["demo.bad"]?.kind).toBe("not-sentence-case");
    expect(byRoute["demo.bad"]?.message).toContain('"Health Checks"');
    expect(byRoute["demo.empty"]?.kind).toBe("empty-label");
  });
});

describe("auditIaPlacement: a route at the address of a settings section", () => {
  const page = defineSettingsPage({
    pluginId: "secrets",
    id: "secrets",
    group: "organization",
    label: "Secrets",
    description: "d",
    icon: "KeyRound",
    sections: [{ id: "list", label: "Secrets", gate: { signedIn: true } }],
  });
  const storage = defineSettingsSection({
    pageId: "secrets",
    pluginId: "storage",
    section: { id: "storage", label: "Storage", gate: { signedIn: true } },
  });
  const load = async () => ({ default: () => null });
  const auditWith = (path: string) => {
    const route: RouteDefinition = {
      id: "other.item",
      pluginId: "other",
      path,
      params: [],
      fullPath: `/settings/secrets${path}`,
      ia: { parentRoute: "secrets.secrets", label: "Item" },
    };
    return auditIaPlacement({
      plugins: [
        { ...plugin({ pluginId: "secrets", routes: [] }), settings: { pages: [{ descriptor: page, load }] } },
        { ...plugin({ pluginId: "storage", routes: [] }), settings: { sections: [{ contribution: storage }] } },
        plugin({ pluginId: "other", routes: [{ route }] }),
      ],
    }).filter((gap) => gap.kind === "settings-section-shadowed");
  };

  it("names the route and the section, declared or contributed", () => {
    for (const section of ["list", "storage"]) {
      const [gap] = auditWith(`/${section}`);
      expect(gap?.message).toContain('route "other.item"');
      expect(gap?.message).toContain(`section "${section}"`);
    }
    expect(auditWith("/:name")[0]?.message).toContain('sections "list", "storage"');
  });

  it("accepts a route with a word of its own", () => {
    expect(auditWith("/item/:name")).toEqual([]);
    expect(auditWith("/:name/edit")).toEqual([]);
  });

  it("lets an item keep the address it had before the section route caught it", () => {
    const sub = defineSettingsPage({
      ...page,
      subRoutes: [
        { path: "/secret/:name", key: "detail", label: "Secret", legacy: ["/settings/secrets/:name"] },
      ],
    });
    expect(
      auditIaPlacement({
        plugins: [
          { ...plugin({ pluginId: "secrets", routes: [] }), settings: { pages: [{ descriptor: sub, load, subRouteLoads: { "/secret/:name": load } }] } },
        ],
      }),
    ).toEqual([]);
  });
});
