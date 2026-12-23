import { describe, expect, it } from "bun:test";
import { IaNodes, defineMessages } from "@checkstack/common";
import { buildIaTree } from "@checkstack/frontend-api";
import { buildBreadcrumbs, shouldShowBreadcrumbTrail } from "./breadcrumbs.logic";

const tree = buildIaTree({
  routes: [
    { id: "catalog.home", path: "/systems", ia: { parent: IaNodes.systems, label: "Systems", icon: "Boxes" } },
    { id: "catalog.systemDetail", path: "/systems/:systemId", ia: { parentRoute: "catalog.home", label: "System" } },
    {
      id: "hc.check",
      path: "/systems/:systemId/health-checks/:configurationId",
      ia: { parentRoute: "catalog.systemDetail", label: "Health check" },
    },
    { id: "secrets.home", path: "/settings/secrets", ia: { parent: IaNodes.settingsOrganization, label: "Secrets", icon: "KeyRound" } },
    { id: "auth.login", path: "/login", ia: { exempt: "auth-flow", reason: "sign-in" } },
    { id: "bare.page", path: "/bare", ia: { parent: IaNodes.explore } as never },
    { id: "orphan", path: "/x/:other/y", ia: { parentRoute: "needs.param", label: "Y" } },
    { id: "needs.param", path: "/x/:other", ia: { parent: IaNodes.explore, label: "X", icon: "Compass" } },
  ],
});

describe("buildBreadcrumbs", () => {
  it("builds a deep trail with params filled and runtime labels", () => {
    const crumbs = buildBreadcrumbs({
      tree,
      routeId: "hc.check",
      pathname: "/systems/s1/health-checks/c1",
      params: { systemId: "s1", configurationId: "c1" },
      labels: { "catalog.systemDetail": "checkout-api" },
    });
    expect(crumbs).toEqual([
      { label: "Systems", to: "/systems" },
      { label: "checkout-api", to: "/systems/s1" },
      { label: "Health check" },
    ]);
  });

  it("inserts page crumbs before the current page", () => {
    const crumbs = buildBreadcrumbs({
      tree,
      routeId: "catalog.systemDetail",
      pathname: "/systems/s1",
      params: { systemId: "s1" },
      labels: { "catalog.systemDetail": "checkout-api" },
      inserted: [{ label: "Payments", to: "/systems/groups" }],
    });
    expect(crumbs).toEqual([
      { label: "Systems", to: "/systems" },
      { label: "Payments", to: "/systems/groups" },
      { label: "checkout-api" },
    ]);
  });

  it("keeps inserted crumbs right after the root on a deeper route", () => {
    const crumbs = buildBreadcrumbs({
      tree,
      routeId: "hc.check",
      pathname: "/systems/s1/health-checks/c1",
      params: { systemId: "s1", configurationId: "c1" },
      labels: { "catalog.systemDetail": "checkout-api" },
      inserted: [{ label: "Payments", to: "/systems?group=g1" }],
    });
    expect(crumbs.map((crumb) => crumb.label)).toEqual([
      "Systems",
      "Payments",
      "checkout-api",
      "Health check",
    ]);
  });

  it("collapses the duplicate level-1 crumb of a landing list", () => {
    expect(
      buildBreadcrumbs({
        tree,
        routeId: "catalog.home",
        pathname: "/systems",
        params: {},
        labels: {},
      }),
    ).toEqual([{ label: "Systems" }]);
  });

  it("puts settings pages under Settings and their section", () => {
    expect(
      buildBreadcrumbs({
        tree,
        routeId: "secrets.home",
        pathname: "/settings/secrets",
        params: {},
        labels: {},
      }),
    ).toEqual([
      { label: "Settings", to: "/settings" },
      { label: "Organization" },
      { label: "Secrets" },
    ]);
  });

  it("gives shell pages a single crumb", () => {
    expect(
      buildBreadcrumbs({ tree, routeId: undefined, pathname: "/", params: {}, labels: {} }),
    ).toEqual([{ label: "Home" }]);
    expect(
      buildBreadcrumbs({ tree, routeId: undefined, pathname: "/monitors/", params: {}, labels: {} }),
    ).toEqual([{ label: "Monitors" }]);
    expect(
      buildBreadcrumbs({ tree, routeId: undefined, pathname: "/nope", params: {}, labels: {} }),
    ).toEqual([]);
  });

  it("encodes params into ancestor links", () => {
    const crumbs = buildBreadcrumbs({
      tree,
      routeId: "orphan",
      pathname: "/x/a%20b/y",
      params: { other: "a b" },
      labels: {},
    });
    expect(crumbs[1]).toEqual({ label: "X", to: "/x/a%20b" });
  });

  it("renders no breadcrumb row for exempt routes (never the raw id)", () => {
    expect(
      buildBreadcrumbs({
        tree,
        routeId: "auth.login",
        pathname: "/login",
        params: {},
        labels: {},
      }),
    ).toEqual([]);
  });

  it("drops an unlabeled crumb instead of showing its route id, and reports it", () => {
    const missing: string[] = [];
    const crumbs = buildBreadcrumbs({
      tree,
      routeId: "bare.page",
      pathname: "/bare",
      params: {},
      labels: {},
      onMissingLabel: (id) => missing.push(id),
    });
    expect(crumbs.map((crumb) => crumb.label)).not.toContain("bare.page");
    expect(missing).toEqual(["bare.page"]);
  });

  it("accepts a runtime label for a route without a static label", () => {
    const crumbs = buildBreadcrumbs({
      tree,
      routeId: "bare.page",
      pathname: "/bare",
      params: {},
      labels: { "bare.page": "Runtime" },
    });
    expect(crumbs.at(-1)).toEqual({ label: "Runtime" });
  });
});

describe("buildBreadcrumbs with message refs", () => {
  const messages = defineMessages({
    plugin: { pluginId: "demo" },
    messages: { systems: "Systems", system: "System" },
  });
  const refTree = buildIaTree({
    routes: [
      {
        id: "demo.home",
        path: "/systems",
        ia: { parent: IaNodes.systems, label: messages.systems, icon: "Boxes" },
      },
      {
        id: "demo.detail",
        path: "/systems/:systemId",
        ia: { parentRoute: "demo.home", label: messages.system },
      },
    ],
  });

  it("renders the default string of every crumb", () => {
    const crumbs = buildBreadcrumbs({
      tree: refTree,
      routeId: "demo.detail",
      pathname: "/systems/s1",
      params: { systemId: "s1" },
      labels: {},
    });
    expect(crumbs).toEqual([
      { label: "Systems", to: "/systems" },
      { label: "System" },
    ]);
  });
});

describe("shouldShowBreadcrumbTrail", () => {
  it("hides a trail that is only the current page's own name", () => {
    expect(shouldShowBreadcrumbTrail({ crumbs: [{ label: "Home" }] })).toBe(false);
    expect(shouldShowBreadcrumbTrail({ crumbs: [] })).toBe(false);
  });

  it("shows a trail with somewhere to go back to, or with siblings to pick", () => {
    expect(
      shouldShowBreadcrumbTrail({ crumbs: [{ label: "Systems", to: "/systems" }, { label: "checkout-api" }] }),
    ).toBe(true);
    expect(
      shouldShowBreadcrumbTrail({ crumbs: [{ label: "Explore", more: [{ label: "Logs", to: "/logs" }] }] }),
    ).toBe(true);
  });
});
