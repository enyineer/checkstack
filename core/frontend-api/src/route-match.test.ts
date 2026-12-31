import { describe, expect, it } from "bun:test";
import {
  comparePatternRank,
  matchPattern,
  matchRouteId,
  normalizePattern,
} from "./route-match";

const routes = [
  { id: "catalog.home", path: "/systems" },
  { id: "catalog.systemDetail", path: "/systems/:systemId" },
  { id: "catalog.config", path: "/systems/config" },
  { id: "dependency.map", path: "/systems/map" },
  {
    id: "healthcheck.historyDetail",
    path: "/systems/:systemId/health-checks/:configurationId",
  },
  { id: "healthcheck.config", path: "/health-checks" },
  { id: "healthcheck.create", path: "/health-checks/new" },
  { id: "healthcheck.history", path: "/health-checks/runs" },
  { id: "healthcheck.edit", path: "/health-checks/:configId" },
  { id: "statuspage.page", path: "/statuspage/view/:slug" },
];

describe("matchRouteId", () => {
  it("prefers a static segment over a param", () => {
    expect(matchRouteId({ pathname: "/systems/map", routes })?.routeId).toBe(
      "dependency.map",
    );
    expect(
      matchRouteId({ pathname: "/systems/config", routes })?.routeId,
    ).toBe("catalog.config");
    expect(
      matchRouteId({ pathname: "/health-checks/new", routes })?.routeId,
    ).toBe("healthcheck.create");
    expect(
      matchRouteId({ pathname: "/health-checks/runs", routes })?.routeId,
    ).toBe("healthcheck.history");
  });

  it("matches params and decodes them", () => {
    expect(matchRouteId({ pathname: "/systems/a%20b", routes })).toEqual({
      routeId: "catalog.systemDetail",
      params: { systemId: "a b" },
    });
    expect(
      matchRouteId({ pathname: "/systems/s1/health-checks/c1", routes }),
    ).toEqual({
      routeId: "healthcheck.historyDetail",
      params: { systemId: "s1", configurationId: "c1" },
    });
  });

  it("ignores a trailing slash", () => {
    expect(matchRouteId({ pathname: "/systems/", routes })?.routeId).toBe(
      "catalog.home",
    );
  });

  it("returns undefined for an unknown path", () => {
    expect(matchRouteId({ pathname: "/nope", routes })).toBeUndefined();
    expect(
      matchRouteId({ pathname: "/statuspage/view", routes }),
    ).toBeUndefined();
  });
});

describe("pattern helpers", () => {
  it("normalizePattern drops param names and trailing slashes", () => {
    expect(normalizePattern("/a/:x/")).toBe(normalizePattern("/a/:y"));
    expect(normalizePattern("/")).toBe("/");
  });

  it("matchPattern requires the same number of segments", () => {
    expect(matchPattern({ pattern: "/a/:x", pathname: "/a" })).toBeUndefined();
    expect(matchPattern({ pattern: "/a/:x", pathname: "/a/1/2" })).toBeUndefined();
  });

  it("comparePatternRank ranks the earlier static segment higher", () => {
    expect(comparePatternRank("/a/b", "/a/:x")).toBeLessThan(0);
    expect(comparePatternRank("/a/:x", "/a/b")).toBeGreaterThan(0);
    expect(comparePatternRank("/a/:x", "/a/:y")).toBe(0);
  });
});
