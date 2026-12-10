import { describe, expect, it } from "bun:test";
import { IaNodes } from "@checkstack/common";
import {
  buildIaTree,
  iaRootOf,
  iaTrail,
  listedAncestorOf,
  type IaRouteInfo,
} from "./ia-tree";

const routes: IaRouteInfo[] = [
  {
    id: "healthcheck.config",
    path: "/health-checks",
    ia: { icon: "Boxes", parent: IaNodes.monitors, label: "Health checks", order: 0 },
  },
  {
    id: "slo.overview",
    path: "/slos",
    ia: { icon: "Boxes", parent: IaNodes.monitors, label: "SLOs", order: 1 },
  },
  {
    id: "healthcheck.history",
    path: "/health-checks/runs",
    ia: { parentRoute: "healthcheck.config", label: "Runs" },
  },
  {
    id: "catalog.home",
    path: "/systems",
    ia: { icon: "Boxes", parent: IaNodes.systems, label: "Systems" },
  },
  {
    id: "catalog.systemDetail",
    path: "/systems/:systemId",
    ia: { parentRoute: "catalog.home", label: "System" },
  },
  {
    id: "healthcheck.historyDetail",
    path: "/systems/:systemId/health-checks/:configurationId",
    ia: { parentRoute: "catalog.systemDetail", label: "Health check" },
  },
  {
    id: "secrets.home",
    path: "/settings/secrets",
    ia: { icon: "Boxes", parent: IaNodes.settingsOrganization, label: "Secrets" },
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
    id: "statuspage.page",
    path: "/statuspage/view/:slug",
    ia: { exempt: "public", reason: "Published status page" },
  },
  { id: "cycle.a", path: "/a", ia: { parentRoute: "cycle.b", label: "A" } },
  { id: "cycle.b", path: "/b", ia: { parentRoute: "cycle.a", label: "B" } },
];

const tree = buildIaTree({ routes });

describe("buildIaTree", () => {
  it("lists node children ordered by order then label", () => {
    expect(
      tree.childrenOfNode.get(IaNodes.monitors)?.map((r) => r.id),
    ).toEqual(["healthcheck.config", "slo.overview"]);
  });

  it("does not list unlisted or route-parented pages", () => {
    expect(tree.childrenOfNode.get(IaNodes.settingsPersonal)).toBeUndefined();
    expect(tree.routes.get("healthcheck.history")?.listed).toBe(false);
  });
});

describe("iaTrail", () => {
  it("walks node -> route for a listed page", () => {
    expect(iaTrail({ tree, routeId: "slo.overview" })).toEqual([
      { kind: "node", id: "monitors", label: "Monitors", path: "/monitors" },
      { kind: "route", id: "slo.overview", label: "SLOs", path: "/slos" },
    ]);
  });

  it("walks the parentRoute chain of a deep page", () => {
    expect(
      iaTrail({ tree, routeId: "healthcheck.historyDetail" }).map(
        (item) => item.id,
      ),
    ).toEqual([
      "systems",
      "catalog.home",
      "catalog.systemDetail",
      "healthcheck.historyDetail",
    ]);
  });

  it("includes Settings and the settings section", () => {
    expect(
      iaTrail({ tree, routeId: "secrets.home" }).map((item) => item.label),
    ).toEqual(["Settings", "Organization", "Secrets"]);
  });

  it("terminates on a cycle", () => {
    expect(iaTrail({ tree, routeId: "cycle.a" }).map((i) => i.id)).toEqual([
      "cycle.b",
      "cycle.a",
    ]);
  });

  it("is empty for an unknown route", () => {
    expect(iaTrail({ tree, routeId: "nope" })).toEqual([]);
  });
});

describe("iaRootOf / listedAncestorOf", () => {
  it("finds the level-1 root of a system sub-page", () => {
    expect(iaRootOf({ tree, routeId: "healthcheck.historyDetail" })).toBe(
      "systems",
    );
    expect(iaRootOf({ tree, routeId: "statuspage.page" })).toBeUndefined();
  });

  it("highlights the nearest listed ancestor", () => {
    expect(listedAncestorOf({ tree, routeId: "healthcheck.history" })).toBe(
      "healthcheck.config",
    );
    expect(
      listedAncestorOf({ tree, routeId: "healthcheck.historyDetail" }),
    ).toBe("catalog.home");
  });

  it("skips entries the user cannot see", () => {
    expect(
      listedAncestorOf({
        tree,
        routeId: "healthcheck.history",
        visible: new Set(["slo.overview"]),
      }),
    ).toBeUndefined();
  });
});
