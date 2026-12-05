import { describe, expect, test } from "bun:test";
import { resourceType, type AccessRule } from "@checkstack/common";
import {
  isGroupCollapsed,
  parseGroupCollapseOverrides,
  selectActiveNavPath,
  selectNavGroups,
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
    const objectType = resourceType({ pluginId: "p" }, "thing");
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
    const objectType = resourceType({ pluginId: "p" }, "child");
    const parentType = resourceType({ pluginId: "cat" }, "system");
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
    const objectType = resourceType({ pluginId: "p" }, "thing");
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

describe("selectActiveNavPath", () => {
  const navPaths = ["/incident/", "/slo/", "/ai/", "/ai/memories", "/healthcheck/config"];

  test("matches a section root with or without its trailing slash", () => {
    expect(selectActiveNavPath({ pathname: "/incident", navPaths })).toBe("/incident/");
    expect(selectActiveNavPath({ pathname: "/incident/", navPaths })).toBe("/incident/");
  });

  test("keeps the section entry active on its sub-pages (merged view/manage)", () => {
    expect(selectActiveNavPath({ pathname: "/incident/config", navPaths })).toBe("/incident/");
    expect(selectActiveNavPath({ pathname: "/slo/config/abc", navPaths })).toBe("/slo/");
  });

  test("keeps Catalog active on catalog management and system detail pages", () => {
    // The catalog has ONE sidebar entry; its management page and each system's
    // detail page are reached from it and must keep it highlighted.
    const paths = [...navPaths, "/catalog/"];
    expect(selectActiveNavPath({ pathname: "/catalog/config", navPaths: paths })).toBe("/catalog/");
    expect(selectActiveNavPath({ pathname: "/catalog/system/abc", navPaths: paths })).toBe("/catalog/");
  });

  test("prefers the most specific matching entry", () => {
    expect(selectActiveNavPath({ pathname: "/ai/memories", navPaths })).toBe("/ai/memories");
    expect(selectActiveNavPath({ pathname: "/ai/chat/1", navPaths })).toBe("/ai/");
  });

  test("does not match a mere string prefix across segments", () => {
    expect(selectActiveNavPath({ pathname: "/incidents-x", navPaths })).toBeUndefined();
    expect(selectActiveNavPath({ pathname: "/healthcheck/configure", navPaths })).toBeUndefined();
  });

  test("returns undefined when nothing matches", () => {
    expect(selectActiveNavPath({ pathname: "/", navPaths })).toBeUndefined();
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
