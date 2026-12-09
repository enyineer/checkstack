import { describe, expect, it } from "bun:test";
import type { DashboardVisibility } from "@checkstack/dashboards-common";
import {
  canViewDashboard,
  filterDashboardsForCaller,
  resolveHomeDashboard,
  type DashboardViewer,
} from "./read-access";

const viewer = (over: Partial<DashboardViewer>): DashboardViewer => ({
  kind: "user",
  hasReadRule: true,
  hasManageRule: false,
  hasPublishedRule: true,
  roles: [],
  ...over,
});
const dash = (visibility: DashboardVisibility, visibleRoleIds: string[] = []) => ({
  visibility,
  visibleRoleIds,
});

describe("canViewDashboard", () => {
  const reader = viewer({});
  const anonymous = viewer({ kind: "anonymous", hasReadRule: false });
  const noRule = viewer({ hasReadRule: false });

  it("team grants and the global manage rule always see it", () => {
    for (const v of ["team", "authenticated", "roles", "public"] as const) {
      expect(canViewDashboard({ viewer: noRule, dashboard: dash(v), hasTeamGrant: true })).toBe(true);
      expect(
        canViewDashboard({
          viewer: viewer({ hasManageRule: true, hasReadRule: false }),
          dashboard: dash(v),
          hasTeamGrant: false,
        }),
      ).toBe(true);
    }
  });

  it("service callers see everything", () => {
    expect(
      canViewDashboard({ viewer: viewer({ kind: "service" }), dashboard: dash("team"), hasTeamGrant: false }),
    ).toBe(true);
  });

  it("team: private to the granted teams", () => {
    expect(canViewDashboard({ viewer: reader, dashboard: dash("team"), hasTeamGrant: false })).toBe(false);
  });

  it("authenticated: any signed-in reader, not anonymous, not without the rule", () => {
    expect(canViewDashboard({ viewer: reader, dashboard: dash("authenticated"), hasTeamGrant: false })).toBe(true);
    expect(
      canViewDashboard({ viewer: viewer({ kind: "application" }), dashboard: dash("authenticated"), hasTeamGrant: false }),
    ).toBe(true);
    expect(canViewDashboard({ viewer: noRule, dashboard: dash("authenticated"), hasTeamGrant: false })).toBe(false);
    expect(canViewDashboard({ viewer: anonymous, dashboard: dash("authenticated"), hasTeamGrant: false })).toBe(false);
  });

  it("roles: only users holding one of the roles", () => {
    const d = dash("roles", ["ops", "sre"]);
    expect(canViewDashboard({ viewer: viewer({ roles: ["sre"] }), dashboard: d, hasTeamGrant: false })).toBe(true);
    expect(canViewDashboard({ viewer: viewer({ roles: ["dev"] }), dashboard: d, hasTeamGrant: false })).toBe(false);
    expect(
      canViewDashboard({ viewer: viewer({ roles: ["sre"], hasReadRule: false }), dashboard: d, hasTeamGrant: false }),
    ).toBe(false);
    expect(
      canViewDashboard({ viewer: viewer({ kind: "application", roles: ["sre"] }), dashboard: d, hasTeamGrant: false }),
    ).toBe(false);
  });

  it("public: signed-in readers and anonymous visitors with the published rule", () => {
    expect(canViewDashboard({ viewer: reader, dashboard: dash("public"), hasTeamGrant: false })).toBe(true);
    expect(canViewDashboard({ viewer: anonymous, dashboard: dash("public"), hasTeamGrant: false })).toBe(true);
    expect(
      canViewDashboard({
        viewer: viewer({ kind: "anonymous", hasReadRule: false, hasPublishedRule: false }),
        dashboard: dash("public"),
        hasTeamGrant: false,
      }),
    ).toBe(false);
  });

  it("anonymous callers never pass through a (spoofed) grant or manage flag", () => {
    expect(
      canViewDashboard({
        viewer: viewer({ kind: "anonymous", hasManageRule: true }),
        dashboard: dash("team"),
        hasTeamGrant: true,
      }),
    ).toBe(false);
  });
});

/** Fake auth: `granted` = dashboard ids with a team grant, `systems` = readable system ids. */
function makeAuth({
  granted = [] as string[],
  systems = [] as string[],
  anonymousRules = ["dashboards.published.read"],
} = {}) {
  return {
    getAnonymousAccessRules: async () => anonymousRules,
    filterPublicObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
      objectIds.filter((id) => systems.includes(id)),
    listAccessibleObjectIds: async ({
      objectType,
      objectIds,
      hasGlobalAccess,
    }: {
      objectType: string;
      objectIds: string[];
      hasGlobalAccess: boolean;
    }) =>
      objectType === "catalog.system"
        ? objectIds.filter((id) => hasGlobalAccess && systems.includes(id))
        : objectIds.filter((id) => granted.includes(id)),
  };
}

const rows = [
  { id: "d-auth", systemId: "s-pub", visibility: "authenticated" as const, visibleRoleIds: [] },
  { id: "d-team", systemId: "s-pub", visibility: "team" as const, visibleRoleIds: [] },
  { id: "d-priv-system", systemId: "s-priv", visibility: "authenticated" as const, visibleRoleIds: [] },
  { id: "g-public", systemId: null, visibility: "public" as const, visibleRoleIds: [] },
];

const run = (
  user: Parameters<typeof filterDashboardsForCaller>[0]["user"],
  auth: ReturnType<typeof makeAuth>,
) => filterDashboardsForCaller({ user, auth, rows }).then((r) => r.map((x) => x.id));

const globalReader = {
  type: "user" as const,
  id: "g",
  accessRules: ["catalog.system.read", "dashboards.dashboard.read"],
};

describe("filterDashboardsForCaller", () => {
  it("a reader sees non-team dashboards on readable systems and global ones", async () => {
    expect(await run(globalReader, makeAuth({ systems: ["s-pub"] }))).toEqual(["d-auth", "g-public"]);
  });

  it("a team grant reveals a team-only dashboard, but never on an unreadable system", async () => {
    const auth = makeAuth({ systems: ["s-pub"], granted: ["d-team", "d-priv-system"] });
    expect(await run(globalReader, auth)).toEqual(["d-auth", "d-team", "g-public"]);
  });

  it("a team viewer with NO global rule sees exactly the dashboards their grants allow", async () => {
    // No dashboards rule at all (only the system read a viewer has): the
    // middleware lets them in through the team grant (typeScoped), and the
    // handler narrows to the granted dashboards plus nothing else (the
    // signed-in/public visibility needs the read rule).
    const teamOnly = {
      type: "user" as const,
      id: "t",
      accessRules: ["catalog.system.read"],
    };
    const auth = makeAuth({ systems: ["s-pub"], granted: ["d-team"] });
    expect(await run(teamOnly, auth)).toEqual(["d-team"]);
    expect(await run(teamOnly, makeAuth({ systems: ["s-pub"] }))).toEqual([]);
  });

  it("anonymous visitors only see public dashboards", async () => {
    expect(await run(undefined, makeAuth({ systems: ["s-pub"] }))).toEqual(["g-public"]);
    expect(await run(undefined, makeAuth({ anonymousRules: [] }))).toEqual([]);
  });

  it("service: everything", async () => {
    expect(await run({ type: "service" }, makeAuth())).toHaveLength(4);
  });
});

describe("resolveHomeDashboard", () => {
  const mine = { id: "mine" };
  const org = { id: "org" };

  it("prefers the caller's own viewable choice", () => {
    expect(
      resolveHomeDashboard({ userChoiceId: "mine", globalChoiceId: "org", readable: [mine, org] }),
    ).toEqual({ source: "user", dashboard: mine });
  });

  it("falls back to the organization home when the own choice is not viewable", () => {
    expect(
      resolveHomeDashboard({ userChoiceId: "mine", globalChoiceId: "org", readable: [org] }),
    ).toEqual({ source: "global", dashboard: org });
  });

  it("falls back to the built-in default when nothing is viewable", () => {
    expect(
      resolveHomeDashboard({ userChoiceId: "mine", globalChoiceId: "org", readable: [] }),
    ).toEqual({ source: "default", dashboard: null });
    expect(
      resolveHomeDashboard({ userChoiceId: null, globalChoiceId: null, readable: [] }),
    ).toEqual({ source: "default", dashboard: null });
  });
});
