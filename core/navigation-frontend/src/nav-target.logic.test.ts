import { describe, expect, it } from "bun:test";
import { hrefForTarget, targetForPage } from "./nav-target.logic";

const systemRoute = {
  id: "catalog.systemDetail",
  path: "/systems/:systemId",
  recent: { resourceType: "catalog.system", idParam: "systemId" },
};
const dashboardRoute = {
  id: "dashboards.view",
  path: "/dashboards/:dashboardId",
  recent: true as const,
};
const plainRoute = { id: "catalog.home", path: "/systems" };

describe("targetForPage", () => {
  it("ignores routes that do not opt in", () => {
    expect(
      targetForPage({ route: plainRoute, params: {}, search: "" }),
    ).toBeUndefined();
    expect(
      targetForPage({ route: undefined, params: {}, search: "" }),
    ).toBeUndefined();
  });

  it("makes a resource target from the id param", () => {
    expect(
      targetForPage({
        route: systemRoute,
        params: { systemId: "s1" },
        search: "?tab=checks",
      }),
    ).toEqual({
      kind: "resource",
      resourceType: "catalog.system",
      resourceId: "s1",
    });
  });

  it("makes a page target with params and search", () => {
    expect(
      targetForPage({
        route: dashboardRoute,
        params: { dashboardId: "d1" },
        search: "?from=now-1h",
      }),
    ).toEqual({
      kind: "page",
      routeId: "dashboards.view",
      params: { dashboardId: "d1" },
      search: "from=now-1h",
    });
  });
});

describe("hrefForTarget", () => {
  const routes = [systemRoute, dashboardRoute, plainRoute];

  it("opens a resource on the route that declares its type", () => {
    expect(
      hrefForTarget({
        target: {
          kind: "resource",
          resourceType: "catalog.system",
          resourceId: "a b",
        },
        routes,
      }),
    ).toBe("/systems/a%20b");
  });

  it("opens a page with params and search", () => {
    expect(
      hrefForTarget({
        target: {
          kind: "page",
          routeId: "dashboards.view",
          params: { dashboardId: "d1" },
          search: "from=now-1h",
        },
        routes,
      }),
    ).toBe("/dashboards/d1?from=now-1h");
  });

  it("returns undefined for unknown routes, types or missing params", () => {
    expect(
      hrefForTarget({ target: { kind: "page", routeId: "gone" }, routes }),
    ).toBeUndefined();
    expect(
      hrefForTarget({
        target: { kind: "resource", resourceType: "x.y", resourceId: "1" },
        routes,
      }),
    ).toBeUndefined();
    expect(
      hrefForTarget({
        target: { kind: "page", routeId: "dashboards.view" },
        routes,
      }),
    ).toBeUndefined();
  });
});
