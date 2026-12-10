import { describe, expect, test } from "bun:test";
import { IaNodes, defineResource, type AccessRule, type IaPlacement, type SettingsPageDescriptor } from "@checkstack/common";
import { buildIaTree } from "@checkstack/frontend-api";
import {
  IA_GROUP_ORDER,
  isGroupCollapsed,
  parseGroupCollapseOverrides,
  selectActiveNavRouteId,
  selectNavGroups,
  selectSidebarRoots,
  selectActiveRoot,
  parseSidebarMode,
  defaultSidebarMode,
  showSettingsEntry,
  type NavLike,
} from "./Sidebar.logic";

const GROUP_ORDER = ["Workspace", "Configuration", "Documentation"] as const;

// Rules carry an owning pluginId; checks match the qualified `${pluginId}.${id}`.
const rule = (id: string): AccessRule =>
  ({ id, resource: id, level: "read", pluginId: "p" }) as unknown as AccessRule;

interface Route {
  path: string;
  nav?: NavLike;
}

const route = (path: string, nav?: Partial<NavLike>): Route => ({
  path,
  nav: nav ? { group: "Configuration", label: path, order: 0, ...nav } : undefined,
});

describe("selectNavGroups", () => {
  test("drops routes without nav", () => {
    const groups = selectNavGroups({
      routes: [route("/a"), route("/b", { group: "Workspace" })],
      accessRules: [],
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((r) => r.path)).toEqual(["/b"]);
  });

  test("hides an entry whose accessRule the user lacks, and drops the now-empty group", () => {
    const groups = selectNavGroups({
      routes: [route("/secret", { group: "Configuration", accessRule: rule("x.manage") })],
      accessRules: [], // anonymous / no grants
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
    });
    // The only Configuration entry is gated away -> the group is not returned.
    expect(groups).toEqual([]);
  });

  test("shows an entry whose accessRule the user satisfies", () => {
    const groups = selectNavGroups({
      routes: [route("/ok", { accessRule: rule("x.read") })],
      accessRules: ["p.x.read"],
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
    });
    expect(groups[0]?.items.map((r) => r.path)).toEqual(["/ok"]);
  });

  test("isVisible predicate gates the entry (Infrastructure: any readable tab)", () => {
    // Simulate Infrastructure: visible only if the user can read a tab. Here the
    // predicate returns false, so the entry (and its lone group) vanish.
    const infra = route("/infrastructure", {
      isVisible: ({ accessRules }) => accessRules.includes("queue.read"),
    });
    expect(
      selectNavGroups({
        routes: [infra],
        accessRules: [],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
      }),
    ).toEqual([]);
    // With the tab grant, it appears.
    expect(
      selectNavGroups({
        routes: [infra],
        accessRules: ["queue.read"],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
      })[0]?.items.map((r) => r.path),
    ).toEqual(["/infrastructure"]);
  });

  test("isVisible receives isAuthenticated (Notification: authenticated only)", () => {
    const notif = route("/notification", {
      isVisible: ({ isAuthenticated }) => isAuthenticated,
    });
    expect(
      selectNavGroups({
        routes: [notif],
        accessRules: [],
        isAuthenticated: false,
        groupOrder: GROUP_ORDER,
      }),
    ).toEqual([]);
    expect(
      selectNavGroups({
        routes: [notif],
        accessRules: [],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
      })[0]?.items.map((r) => r.path),
    ).toEqual(["/notification"]);
  });

  test("isVisible receives isInAnyTeam (Teams: global read OR any team)", () => {
    // Mirrors the Teams entry: shown to a global reader OR a member/manager of
    // any team; hidden from a user who is neither.
    const teams = route("/teams", {
      isVisible: ({ accessRules, isInAnyTeam }) =>
        isInAnyTeam || accessRules.includes("auth.teams.read"),
    });
    // Neither global read nor any team => hidden.
    expect(
      selectNavGroups({
        routes: [teams],
        accessRules: [],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
        isInAnyTeam: false,
      }),
    ).toEqual([]);
    // In a team (no global rule) => shown.
    expect(
      selectNavGroups({
        routes: [teams],
        accessRules: [],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
        isInAnyTeam: true,
      })[0]?.items.map((r) => r.path),
    ).toEqual(["/teams"]);
    // Global reader, in no team => still shown.
    expect(
      selectNavGroups({
        routes: [teams],
        accessRules: ["auth.teams.read"],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
        isInAnyTeam: false,
      })[0]?.items.map((r) => r.path),
    ).toEqual(["/teams"]);
  });

  test("isInAnyTeam defaults to false when not passed", () => {
    const teams = route("/teams", {
      isVisible: ({ isInAnyTeam }) => isInAnyTeam,
    });
    expect(
      selectNavGroups({
        routes: [teams],
        accessRules: [],
        isAuthenticated: true,
        groupOrder: GROUP_ORDER,
      }),
    ).toEqual([]);
  });

  test("shows a manageCapability entry when the team set has its objectType, without the global rule", () => {
    const objectType = defineResource({ pluginId: "p" }, "thing", { label: "Thing", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;
    const groups = selectNavGroups({
      routes: [route("/mgmt", { accessRule: rule("x.manage"), manageCapability: { objectType } })],
      accessRules: [], // no global rule
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
      manageableTypes: new Set<string>([objectType]),
    });
    expect(groups[0]?.items.map((r) => r.path)).toEqual(["/mgmt"]);
  });

  test("shows a manageCapability entry via its parentType (managing the parent unlocks it)", () => {
    const objectType = defineResource({ pluginId: "p" }, "child", { label: "Child", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;
    const parentType = defineResource({ pluginId: "cat" }, "system", { label: "System", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;
    const groups = selectNavGroups({
      routes: [
        route("/child", {
          accessRule: rule("x.manage"),
          manageCapability: { objectType, parentType },
        }),
      ],
      accessRules: [],
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
      manageableTypes: new Set<string>([parentType]),
    });
    expect(groups[0]?.items.map((r) => r.path)).toEqual(["/child"]);
  });

  test("hides a manageCapability entry when the team set lacks the type and the rule is absent", () => {
    const objectType = defineResource({ pluginId: "p" }, "thing", { label: "Thing", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;
    const groups = selectNavGroups({
      routes: [route("/mgmt", { accessRule: rule("x.manage"), manageCapability: { objectType } })],
      accessRules: [],
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
      manageableTypes: new Set<string>(["something.else"]),
    });
    expect(groups).toEqual([]);
  });

  test("both accessRule AND isVisible must pass", () => {
    const r = route("/both", {
      accessRule: rule("x.read"),
      isVisible: ({ isAuthenticated }) => isAuthenticated,
    });
    // Has the rule but not authenticated -> hidden.
    expect(
      selectNavGroups({
        routes: [r],
        accessRules: ["p.x.read"],
        isAuthenticated: false,
        groupOrder: GROUP_ORDER,
      }),
    ).toEqual([]);
  });

  test("orders groups by groupOrder then alphabetically, items by order then label", () => {
    const groups = selectNavGroups({
      routes: [
        route("/z", { group: "Documentation", order: 0, label: "Z" }),
        route("/w", { group: "Workspace", order: 0, label: "W" }),
        route("/c2", { group: "Configuration", order: 2, label: "C2" }),
        route("/c1", { group: "Configuration", order: 1, label: "C1" }),
        route("/x", { group: "Xtra", order: 0, label: "X" }), // unknown group -> last
      ],
      accessRules: [],
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
    });
    expect(groups.map((g) => g.group)).toEqual([
      "Workspace",
      "Configuration",
      "Documentation",
      "Xtra",
    ]);
    expect(
      groups.find((g) => g.group === "Configuration")?.items.map((r) => r.path),
    ).toEqual(["/c1", "/c2"]);
  });

  test("marks single-entry groups flat and multi-entry groups not flat", () => {
    const groups = selectNavGroups({
      routes: [
        route("/solo", { group: "Workspace" }),
        route("/c1", { group: "Configuration", order: 1 }),
        route("/c2", { group: "Configuration", order: 2 }),
      ],
      accessRules: [],
      isAuthenticated: true,
      groupOrder: GROUP_ORDER,
    });
    expect(groups.find((g) => g.group === "Workspace")?.flat).toBe(true);
    expect(groups.find((g) => g.group === "Configuration")?.flat).toBe(false);
  });
});

describe("selectActiveNavRouteId", () => {
  const routes: { id: string; path: string; ia: IaPlacement }[] = [
    {
      id: "catalog.home",
      path: "/systems",
      ia: { parent: IaNodes.systems, label: "Systems" },
    },
    {
      id: "catalog.config",
      path: "/systems/config",
      ia: { parentRoute: "catalog.home", label: "Manage systems" },
    },
    {
      id: "catalog.systemDetail",
      path: "/systems/:systemId",
      ia: { parentRoute: "catalog.home", label: "System" },
    },
    {
      id: "dependency.map",
      path: "/systems/map",
      ia: { parent: IaNodes.systems, label: "Dependency map" },
    },
    {
      id: "healthcheck.config",
      path: "/health-checks",
      ia: { parent: IaNodes.monitors, label: "Health checks" },
    },
    {
      id: "healthcheck.history",
      path: "/health-checks/runs",
      ia: { parentRoute: "healthcheck.config", label: "Runs" },
    },
    {
      id: "healthcheck.historyDetail",
      path: "/systems/:systemId/health-checks/:configurationId",
      ia: { parentRoute: "catalog.systemDetail", label: "Health check" },
    },
    {
      id: "notification.home",
      path: "/notifications",
      ia: {
        parent: IaNodes.settingsPersonal,
        label: "Notifications inbox",
        listed: false,
      },
    },
    {
      id: "notification.settings",
      path: "/settings/notifications",
      ia: { parent: IaNodes.settingsPersonal, label: "Notifications" },
    },
  ];
  const tree = buildIaTree({ routes });
  const allVisible = new Set([
    "catalog.home",
    "dependency.map",
    "healthcheck.config",
    "notification.settings",
  ]);
  const active = (pathname: string, visibleNavIds = allVisible) =>
    selectActiveNavRouteId({ pathname, routes, tree, visibleNavIds });

  test("highlights a listed page on its own URL, with or without a trailing slash", () => {
    expect(active("/systems")).toBe("catalog.home");
    expect(active("/systems/")).toBe("catalog.home");
    expect(active("/systems/map")).toBe("dependency.map");
  });

  test("keeps the section entry active on its child pages", () => {
    expect(active("/systems/config")).toBe("catalog.home");
    expect(active("/systems/abc")).toBe("catalog.home");
    expect(active("/health-checks/runs")).toBe("healthcheck.config");
  });

  test("a system's health check page highlights Systems, not Health checks", () => {
    // Before: URL-prefix matching highlighted nothing on
    // /healthcheck/history/:systemId/:configurationId.
    expect(active("/systems/s1/health-checks/c1")).toBe("catalog.home");
  });

  test("an unlisted page whose ancestors are not listed highlights nothing", () => {
    expect(active("/notifications")).toBeUndefined();
  });

  test("a hidden section entry is not highlighted", () => {
    expect(
      active("/health-checks/runs", new Set(["catalog.home"])),
    ).toBeUndefined();
  });

  test("returns undefined for Home and unknown URLs", () => {
    expect(active("/")).toBeUndefined();
    expect(active("/healthcheck/config")).toBeUndefined();
  });
});

describe("IA_GROUP_ORDER", () => {
  test("orders level-1 nodes before the settings sections", () => {
    expect(IA_GROUP_ORDER.indexOf(IaNodes.systems)).toBeLessThan(
      IA_GROUP_ORDER.indexOf(IaNodes.monitors),
    );
    expect(IA_GROUP_ORDER.indexOf(IaNodes.automations)).toBeLessThan(
      IA_GROUP_ORDER.indexOf(IaNodes.settingsPersonal),
    );
  });
});

describe("parseGroupCollapseOverrides", () => {
  test("keeps only boolean entries", () => {
    expect(parseGroupCollapseOverrides('{"A":true,"B":false,"C":1}')).toEqual({ A: true, B: false });
  });

  test("tolerates missing, malformed and wrong-shaped input", () => {
    expect(parseGroupCollapseOverrides(null)).toEqual({});
    expect(parseGroupCollapseOverrides("not json")).toEqual({});
    expect(parseGroupCollapseOverrides('["A"]')).toEqual({});
  });
});

describe("isGroupCollapsed", () => {
  const collapsedByDefault = new Set(["Platform"]);

  test("follows the default when the user made no choice", () => {
    expect(isGroupCollapsed({ group: "Platform", overrides: {}, collapsedByDefault, activeGroup: undefined })).toBe(true);
    expect(isGroupCollapsed({ group: "Monitoring", overrides: {}, collapsedByDefault, activeGroup: undefined })).toBe(false);
  });

  test("expands a default-collapsed group while one of its pages is open", () => {
    expect(isGroupCollapsed({ group: "Platform", overrides: {}, collapsedByDefault, activeGroup: "Platform" })).toBe(false);
  });

  test("an explicit user choice always wins", () => {
    expect(isGroupCollapsed({ group: "Platform", overrides: { Platform: false }, collapsedByDefault, activeGroup: undefined })).toBe(false);
    expect(isGroupCollapsed({ group: "Platform", overrides: { Platform: true }, collapsedByDefault, activeGroup: "Platform" })).toBe(true);
    expect(isGroupCollapsed({ group: "Monitoring", overrides: { Monitoring: true }, collapsedByDefault, activeGroup: undefined })).toBe(true);
  });
});

describe("selectSidebarRoots", () => {
  const listed = (path: string, group: string, label = path, order = 0) => ({
    path,
    nav: { group, label, order },
  });

  test("always shows Home and hides nodes without a visible child", () => {
    const roots = selectSidebarRoots({
      visibleRoutes: [listed("/systems", IaNodes.systems, "Systems")],
    });
    expect(roots.map((r) => r.id)).toEqual([IaNodes.home, IaNodes.systems]);
  });

  test("keeps level-1 order and drops the child that is the landing itself", () => {
    const roots = selectSidebarRoots({
      visibleRoutes: [
        listed("/incidents", IaNodes.incidents, "Incidents", 0),
        listed("/status-pages", IaNodes.incidents, "Status pages", 2),
        listed("/maintenance", IaNodes.incidents, "Maintenance", 1),
        listed("/health-checks", IaNodes.monitors, "Health checks"),
      ],
    });
    expect(roots.map((r) => r.id)).toEqual([
      IaNodes.home,
      IaNodes.monitors,
      IaNodes.incidents,
    ]);
    const incidents = roots.find((r) => r.id === IaNodes.incidents);
    expect(incidents?.children.map((c) => c.path)).toEqual([
      "/maintenance",
      "/status-pages",
    ]);
  });

  test("settings sections are never level-1 entries", () => {
    const roots = selectSidebarRoots({
      visibleRoutes: [listed("/settings/secrets", IaNodes.settingsOrganization)],
    });
    expect(roots.map((r) => r.id)).toEqual([IaNodes.home]);
  });
});

describe("selectActiveRoot", () => {
  const routes = [
    { id: "catalog.home", path: "/systems" },
    { id: "catalog.systemDetail", path: "/systems/:systemId" },
    { id: "hc.check", path: "/systems/:systemId/health-checks/:cid" },
    { id: "secrets.home", path: "/settings/secrets" },
    { id: "hc.list", path: "/health-checks" },
  ];
  const tree = buildIaTree({
    routes: [
      { id: "catalog.home", path: "/systems", ia: { parent: IaNodes.systems, label: "Systems" } },
      { id: "catalog.systemDetail", path: "/systems/:systemId", ia: { parentRoute: "catalog.home", label: "System" } },
      { id: "hc.check", path: "/systems/:systemId/health-checks/:cid", ia: { parentRoute: "catalog.systemDetail", label: "Health check" } },
      { id: "secrets.home", path: "/settings/secrets", ia: { parent: IaNodes.settingsOrganization, label: "Secrets" } },
      { id: "hc.list", path: "/health-checks", ia: { parent: IaNodes.monitors, label: "Health checks" } },
    ],
  });
  const active = (pathname: string) =>
    selectActiveRoot({ pathname, routes, tree });

  test("a deep system page belongs to Systems", () => {
    expect(active("/systems/1/health-checks/2")).toBe(IaNodes.systems);
  });

  test("settings pages belong to Settings", () => {
    expect(active("/settings/secrets")).toBe(IaNodes.settings);
    expect(active("/settings")).toBe(IaNodes.settings);
  });

  test("shell pages resolve by landing", () => {
    expect(active("/")).toBe(IaNodes.home);
    expect(active("/monitors")).toBe(IaNodes.monitors);
    expect(active("/explore/")).toBe(IaNodes.explore);
    expect(active("/health-checks")).toBe(IaNodes.monitors);
  });

  test("unknown paths have no root", () => {
    expect(active("/nope")).toBeUndefined();
  });
});

describe("sidebar mode", () => {
  test("parses persisted values defensively", () => {
    expect(parseSidebarMode({ raw: "rail", fallback: "docked" })).toBe("rail");
    expect(parseSidebarMode({ raw: "x", fallback: "docked" })).toBe("docked");
    expect(parseSidebarMode({ raw: null, fallback: "rail" })).toBe("rail");
  });

  test("defaults to the rail below 1280px", () => {
    expect(defaultSidebarMode({ viewportWidth: 1024 })).toBe("rail");
    expect(defaultSidebarMode({ viewportWidth: 1440 })).toBe("docked");
    expect(defaultSidebarMode({ viewportWidth: undefined })).toBe("docked");
  });
});

describe("showSettingsEntry", () => {
  const appearance: SettingsPageDescriptor = {
    pluginId: "theme",
    id: "appearance",
    group: "personal",
    label: "Appearance",
    description: "Theme and motion",
    iconName: "Palette",
    sections: [{ id: "theme", label: "Theme", gate: { requiresAuth: true } }],
  };
  const guest = {
    accessRules: [],
    isAuthenticated: false,
    isInAnyTeam: false,
    managesAnyTeam: false,
    manageableTypes: new Set<string>(),
  };

  test("hides Settings for a guest who can open no settings page", () => {
    expect(
      showSettingsEntry({ pages: [appearance], sections: [], principal: guest, loading: false }),
    ).toBe(false);
  });

  test("shows Settings for a signed-in user with a personal page", () => {
    expect(
      showSettingsEntry({
        pages: [appearance],
        sections: [],
        principal: { ...guest, isAuthenticated: true },
        loading: false,
      }),
    ).toBe(true);
  });

  test("keeps Settings while access is still loading", () => {
    expect(
      showSettingsEntry({ pages: [appearance], sections: [], principal: guest, loading: true }),
    ).toBe(true);
  });
});
