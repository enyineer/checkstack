import { describe, expect, it } from "bun:test";
import { IaNodes } from "@checkstack/common";
import { buildIaTree } from "@checkstack/frontend-api";
import { buildBreadcrumbs } from "./breadcrumbs.logic";

const tree = buildIaTree({
  routes: [
    { id: "catalog.home", path: "/systems", ia: { parent: IaNodes.systems, label: "Systems" } },
    { id: "catalog.systemDetail", path: "/systems/:systemId", ia: { parentRoute: "catalog.home", label: "System" } },
    {
      id: "hc.check",
      path: "/systems/:systemId/health-checks/:configurationId",
      ia: { parentRoute: "catalog.systemDetail", label: "Health check" },
    },
    { id: "secrets.home", path: "/settings/secrets", ia: { parent: IaNodes.settingsOrganization, label: "Secrets" } },
    { id: "orphan", path: "/x/:other/y", ia: { parentRoute: "needs.param", label: "Y" } },
    { id: "needs.param", path: "/x/:other", ia: { parent: IaNodes.explore, label: "X" } },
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
});
