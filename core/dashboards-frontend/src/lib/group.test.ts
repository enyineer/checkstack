import { describe, expect, it } from "bun:test";
import type { DashboardSummary } from "@checkstack/dashboards-common";
import { groupDashboards } from "./group";

function summary(
  over: Partial<DashboardSummary> & { id: string; systemId: string | null },
): DashboardSummary {
  return {
    title: over.id,
    visibility: "authenticated",
    visibleRoleIds: [],
    description: null,
    tags: [],
    panelCount: 0,
    createdBy: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...over,
  };
}

describe("groupDashboards", () => {
  const systemNames = new Map([
    ["s1", "Payments"],
    ["s2", "Auth"],
  ]);
  const dashboards = [
    summary({ id: "d1", systemId: "s1", title: "Zeta" }),
    summary({ id: "d2", systemId: "s1", title: "Alpha", tags: ["prod"] }),
    summary({ id: "d3", systemId: "s2", title: "Login" }),
  ];

  it("groups by system, sorted by system then title", () => {
    const groups = groupDashboards({ dashboards, systemNames, search: "" });
    expect(groups.map((g) => g.systemName)).toEqual(["Auth", "Payments"]);
    expect(groups[1]?.dashboards.map((d) => d.title)).toEqual(["Alpha", "Zeta"]);
  });

  it("filters by title, system name and tag", () => {
    expect(groupDashboards({ dashboards, systemNames, search: "prod" })[0]?.dashboards).toHaveLength(1);
    expect(groupDashboards({ dashboards, systemNames, search: "auth" })).toHaveLength(1);
    expect(groupDashboards({ dashboards, systemNames, search: "nothing" })).toHaveLength(0);
  });

  it("puts global dashboards in their own group, first", () => {
    const groups = groupDashboards({
      dashboards: [summary({ id: "a", systemId: "s1" }), summary({ id: "home", systemId: null })],
      systemNames,
      search: "",
    });
    expect(groups.map((g) => [g.systemId, g.systemName])).toEqual([
      [null, "Global dashboards"],
      ["s1", "Payments"],
    ]);
  });
});
