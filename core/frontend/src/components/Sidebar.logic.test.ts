import { describe, expect, test } from "bun:test";
import {
  IaNodes,
  PUBLIC_GATE,
  SIGNED_IN_GATE,
  defineAccessRule,
  defineResource,
  type Gate,
  type GatePrincipal,
  type IaPlacement,
  type SettingsPageDescriptor,
  NO_TEAM_GRANTS,
  teamGrantTypes,
} from "@checkstack/common";
import { buildIaTree } from "@checkstack/frontend-api/host";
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
  isUnderPathPrefix,
  resolveSidebarMode,
  effectiveSidebarMode,
  nextBackTo,
  revealGroupOf,
  revealNeedsAppList,
  revealNeedsDockedList,
  type NavLike,
} from "./Sidebar.logic";

const it = test;
const GROUP_ORDER = ["Workspace", "Configuration", "Documentation"] as const;

const rule = ({
  resource,
  level = "read",
}: {
  resource: string;
  level?: "read" | "manage";
}) => defineAccessRule({ plugin: { pluginId: "p" }, label: "Test", labelPlural: "Tests", resource, level, description: resource });

const levels = {
  read: { description: "read" },
  manage: { description: "manage" },
};

function principal(overrides: Partial<GatePrincipal> = {}): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
    ...overrides,
  };
}

interface Route {
  path: string;
  nav?: NavLike;
}

const route = (path: string, nav?: Partial<NavLike>): Route => ({
  path,
  nav: nav
    ? { group: "Configuration", label: path, order: 0, gate: PUBLIC_GATE, ...nav }
    : undefined,
});

const paths = (groups: ReturnType<typeof selectNavGroups<Route>>, group?: string) =>
  (group === undefined ? groups[0] : groups.find((g) => g.group === group))?.items.map(
    (r) => r.path,
  );

describe("selectNavGroups", () => {
  test("drops routes without nav", () => {
    const groups = selectNavGroups({
      routes: [route("/a"), route("/b", { group: "Workspace" })],
      principal: principal(),
      groupOrder: GROUP_ORDER,
    });
    expect(groups).toHaveLength(1);
    expect(paths(groups)).toEqual(["/b"]);
  });

  test("hides an entry whose rule the user lacks, and drops the now-empty group", () => {
    const groups = selectNavGroups({
      routes: [
        route("/secret", {
          group: "Configuration",
          gate: { anyRule: [rule({ resource: "x", level: "manage" })] },
        }),
      ],
      principal: principal(),
      groupOrder: GROUP_ORDER,
    });
    // The only Configuration entry is gated away -> the group is not returned.
    expect(groups).toEqual([]);
  });

  test("shows an entry whose rule the user satisfies", () => {
    const groups = selectNavGroups({
      routes: [route("/ok", { gate: { anyRule: [rule({ resource: "x" })] } })],
      principal: principal({ accessRules: ["p.x.read"] }),
      groupOrder: GROUP_ORDER,
    });
    expect(paths(groups)).toEqual(["/ok"]);
  });

  test("a signedIn gate hides the entry from guests (Notification: authenticated only)", () => {
    const notif = route("/notification", { gate: SIGNED_IN_GATE });
    expect(
      selectNavGroups({
        routes: [notif],
        principal: principal({ isAuthenticated: false }),
        groupOrder: GROUP_ORDER,
      }),
    ).toEqual([]);
    expect(
      paths(
        selectNavGroups({
          routes: [notif],
          principal: principal(),
          groupOrder: GROUP_ORDER,
        }),
      ),
    ).toEqual(["/notification"]);
  });

  test("an any-gate admits a global reader OR a team member (Teams)", () => {
    const teams = route("/teams", {
      gate: {
        any: [
          { anyRule: [rule({ resource: "teams" })] },
          { inAnyTeam: true },
        ],
      },
    });
    const show = (facts: Partial<GatePrincipal>) =>
      paths(
        selectNavGroups({
          routes: [teams],
          principal: principal(facts),
          groupOrder: GROUP_ORDER,
        }),
      );
    expect(show({})).toBeUndefined();
    expect(show({ isInAnyTeam: true })).toEqual(["/teams"]);
    expect(show({ accessRules: ["p.teams.read"] })).toEqual(["/teams"]);
  });

  test("a procedure gate shows the entry to a team-scoped user without the global rule", () => {
    const thing = defineResource({
      plugin: { pluginId: "p" },
      id: "thing",
      label: "Thing",
      labelPlural: "Things",
      levels,
    });
    const gate: Gate = {
      procedure: {
        "~orpc": {
          meta: {
            userType: "authenticated",
            operationType: "mutation",
            access: [thing.rules.manage],
            instanceAccess: { by: "type" },
          },
        },
      },
    };
    const mgmt = route("/mgmt", { gate });
    const show = (facts: Partial<GatePrincipal>) =>
      paths(
        selectNavGroups({
          routes: [mgmt],
          principal: principal(facts),
          groupOrder: GROUP_ORDER,
        }),
      );
    expect(show({ teamGrants: teamGrantTypes({ manage: [thing.type], create: [thing.type] }) })).toEqual(["/mgmt"]);
    expect(show({ accessRules: ["p.thing.manage"] })).toEqual(["/mgmt"]);
    expect(show({})).toBeUndefined();
  });

  test("an all-gate needs every clause", () => {
    const both = route("/both", {
      gate: { all: [{ anyRule: [rule({ resource: "x" })] }, SIGNED_IN_GATE] },
    });
    // Has the rule but not signed in -> hidden.
    expect(
      selectNavGroups({
        routes: [both],
        principal: principal({ accessRules: ["p.x.read"], isAuthenticated: false }),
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
      principal: principal(),
      groupOrder: GROUP_ORDER,
    });
    expect(groups.map((g) => g.group)).toEqual([
      "Workspace",
      "Configuration",
      "Documentation",
      "Xtra",
    ]);
    expect(paths(groups, "Configuration")).toEqual(["/c1", "/c2"]);
  });

  test("marks single-entry groups flat and multi-entry groups not flat", () => {
    const groups = selectNavGroups({
      routes: [
        route("/solo", { group: "Workspace" }),
        route("/c1", { group: "Configuration", order: 1 }),
        route("/c2", { group: "Configuration", order: 2 }),
      ],
      principal: principal(),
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
      ia: { parent: IaNodes.systems, label: "Systems", icon: "Boxes" },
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
      ia: { parent: IaNodes.systems, label: "Dependency map", icon: "GitBranch" },
    },
    {
      id: "healthcheck.config",
      path: "/health-checks",
      ia: { parent: IaNodes.monitors, label: "Health checks", icon: "HeartPulse" },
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
      ia: { parent: IaNodes.settingsPersonal, label: "Notifications", icon: "Bell" },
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
    nav: { group, label, order, gate: PUBLIC_GATE },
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
      { id: "catalog.home", path: "/systems", ia: { parent: IaNodes.systems, label: "Systems", icon: "Boxes" } },
      { id: "catalog.systemDetail", path: "/systems/:systemId", ia: { parentRoute: "catalog.home", label: "System" } },
      { id: "hc.check", path: "/systems/:systemId/health-checks/:cid", ia: { parentRoute: "catalog.systemDetail", label: "Health check" } },
      { id: "secrets.home", path: "/settings/secrets", ia: { parent: IaNodes.settingsOrganization, label: "Secrets", icon: "KeyRound" } },
      { id: "hc.list", path: "/health-checks", ia: { parent: IaNodes.monitors, label: "Health checks", icon: "HeartPulse" } },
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
    icon: "Palette",
    sections: [{ id: "theme", label: "Theme", gate: { signedIn: true } }],
  };
  const guest = {
    accessRules: [],
    isAuthenticated: false,
    isInAnyTeam: false,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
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

describe("sidebar modes", () => {
  const modes = [{ pathPrefix: "/settings", id: "settings" }];

  it("matches the prefix itself and its sub-paths, segment-aware", () => {
    expect(isUnderPathPrefix({ pathname: "/settings", prefix: "/settings" })).toBe(true);
    expect(isUnderPathPrefix({ pathname: "/settings/", prefix: "/settings" })).toBe(true);
    expect(isUnderPathPrefix({ pathname: "/settings/access/role/new", prefix: "/settings" })).toBe(true);
    expect(isUnderPathPrefix({ pathname: "/settingsfoo", prefix: "/settings" })).toBe(false);
    expect(isUnderPathPrefix({ pathname: "/systems", prefix: "/settings" })).toBe(false);
  });

  it("resolves the mode for a settings URL and none for app URLs", () => {
    expect(resolveSidebarMode({ pathname: "/settings/gitops/provider/new", modes })?.id).toBe("settings");
    expect(resolveSidebarMode({ pathname: "/", modes })).toBeUndefined();
    expect(resolveSidebarMode({ pathname: "/health-checks", modes })).toBeUndefined();
    expect(resolveSidebarMode({ pathname: "/anything", modes: [] })).toBeUndefined();
  });

  it("prefers the longest matching prefix", () => {
    const nested = [
      { pathPrefix: "/settings", id: "outer" },
      { pathPrefix: "/settings/deep", id: "inner" },
    ];
    expect(resolveSidebarMode({ pathname: "/settings/deep/x", modes: nested })?.id).toBe("inner");
    expect(resolveSidebarMode({ pathname: "/settings/other", modes: nested })?.id).toBe("outer");
  });

  it("always renders a mode docked and leaves the app preference alone", () => {
    expect(effectiveSidebarMode({ preference: "rail", modeActive: true })).toBe("docked");
    expect(effectiveSidebarMode({ preference: "rail", modeActive: false })).toBe("rail");
    expect(effectiveSidebarMode({ preference: "docked", modeActive: false })).toBe("docked");
  });

  it("remembers app locations for Back to app and keeps them while in a mode", () => {
    expect(
      nextBackTo({ pathname: "/systems", current: "/systems?q=a", previous: undefined, modes }),
    ).toBe("/systems?q=a");
    expect(
      nextBackTo({ pathname: "/settings/x", current: "/settings/x", previous: "/systems?q=a", modes }),
    ).toBe("/systems?q=a");
    expect(
      nextBackTo({ pathname: "/settings", current: "/settings", previous: undefined, modes }),
    ).toBe("/");
  });
});

describe("revealGroupOf / revealNeedsDockedList", () => {
  const roots = [
    {
      id: IaNodes.incidents,
      label: "Incidents",
      landing: "/incidents",
      children: [{ id: "incident.list" }, { id: "maintenance.list" }],
    },
    { id: IaNodes.systems, label: "Systems", landing: "/systems", children: [] },
  ] as unknown as Parameters<typeof revealGroupOf>[0]["roots"];

  test("a child entry names the group that holds it", () => {
    expect(
      revealGroupOf({ roots, anchor: "nav:route:maintenance.list" }),
    ).toBe(IaNodes.incidents);
  });
  test("level-1, settings and unknown entries name no group", () => {
    expect(revealGroupOf({ roots, anchor: "nav:node:systems" })).toBeUndefined();
    expect(
      revealGroupOf({ roots, anchor: "nav:settings:auth.users" }),
    ).toBeUndefined();
    expect(revealGroupOf({ roots, anchor: "nav:route:nope" })).toBeUndefined();
    expect(revealGroupOf({ roots, anchor: "incident.create" })).toBeUndefined();
  });
  test("only a child entry needs the docked list", () => {
    expect(revealNeedsDockedList({ anchor: "nav:route:incident.list" })).toBe(true);
    expect(revealNeedsDockedList({ anchor: "nav:node:systems" })).toBe(false);
    expect(revealNeedsDockedList({ anchor: undefined })).toBe(false);
  });
});

describe("revealNeedsAppList", () => {
  it("brings the app's own list back for its entries, also on a settings page", () => {
    expect(revealNeedsAppList({ anchor: "nav:route:catalog.groups" })).toBe(true);
    expect(revealNeedsAppList({ anchor: "nav:node:systems" })).toBe(true);
    expect(revealNeedsAppList({ anchor: "nav:node:settings" })).toBe(true);
    expect(revealNeedsAppList({ anchor: "nav:settings:auth.profile" })).toBe(false);
    expect(revealNeedsAppList({ anchor: "notification.bell" })).toBe(false);
    expect(revealNeedsAppList({ anchor: undefined })).toBe(false);
  });
});
