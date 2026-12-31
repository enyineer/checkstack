import { describe, expect, it } from "bun:test";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import type { DashboardVisibility } from "@checkstack/dashboards-common";
import {
  canViewDashboard,
  filterDashboardsForCaller,
  resolveHomePins,
  unpinnableDashboardIds,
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

  it("public: a signed-in caller without the read rule opens it like a visitor", () => {
    for (const kind of ["user", "application"] as const) {
      const signedIn = viewer({ kind, hasReadRule: false });
      expect(canViewDashboard({ viewer: signedIn, dashboard: dash("public"), hasTeamGrant: false })).toBe(true);
      for (const other of ["team", "authenticated", "roles"] as const) {
        expect(canViewDashboard({ viewer: signedIn, dashboard: dash(other, ["r"]), hasTeamGrant: false })).toBe(false);
      }
      expect(
        canViewDashboard({
          viewer: viewer({ kind, hasReadRule: false, hasPublishedRule: false }),
          dashboard: dash("public"),
          hasTeamGrant: false,
        }),
      ).toBe(false);
    }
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

/**
 * The platform decision comes from the shared inheritance world: `granted` =
 * dashboard ids with a direct team grant, `privateSystems` = systems carrying
 * the privacy marker (their dashboards inherit it).
 */
function makeAuth({
  granted = [] as string[],
  privateSystems = ["s-priv"] as string[],
  anonymousRules = ["dashboards.published.read"],
} = {}) {
  const world = createInheritanceWorld({
    childType: "dashboards.dashboard",
    kind: "configuration",
  });
  world.setTeams({ userId: "t", teamIds: ["team"] });
  for (const row of rows) {
    if (row.systemId) {
      world.setLinks({ childId: row.id, systemIds: [row.systemId] });
    }
    if (granted.includes(row.id)) {
      world.setChildTuples({
        childId: row.id,
        tuples: [teamRole({ teamId: "team", role: "viewer" })],
      });
    }
  }
  for (const systemId of privateSystems) {
    world.setSystemTuples({ systemId, tuples: [PRIVATE_MARKER] });
  }
  return {
    ...world.auth,
    getAnonymousAccessRules: async () => anonymousRules,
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
  accessRules: ["dashboards.dashboard.read"],
};
/** Same rules, but on the team that holds the direct grants. */
const teamReader = { ...globalReader, id: "t" };

describe("filterDashboardsForCaller", () => {
  it("a reader sees non-team dashboards on public systems and global ones", async () => {
    expect(await run(globalReader, makeAuth())).toEqual(["d-auth", "g-public"]);
  });

  it("a team grant reveals a team-only dashboard, but a private system still hides it from a non-member", async () => {
    // `g` is not on the team: the grant does not apply to them.
    expect(await run(globalReader, makeAuth({ granted: ["d-team"] }))).toEqual([
      "d-auth",
      "g-public",
    ]);
    // A member of the granting team sees the team-only dashboard.
    expect(await run(teamReader, makeAuth({ granted: ["d-team"] }))).toEqual([
      "d-auth",
      "d-team",
      "g-public",
    ]);
  });

  it("a team role on the private system reveals its dashboards", async () => {
    const auth = makeAuth({ granted: ["d-priv-system"] });
    expect(await run(teamReader, auth)).toContain("d-priv-system");
    expect(await run(globalReader, auth)).not.toContain("d-priv-system");
  });

  it("a team viewer with NO global rule sees exactly the dashboards their grants allow", async () => {
    // No dashboards rule at all: the middleware lets them in through the team
    // grant (type-scoped), and the handler narrows to the granted dashboards
    // and the public ones a visitor could open (none here: switched off).
    const teamOnly = { type: "user" as const, id: "t", accessRules: [] };
    const closed = { anonymousRules: [] };
    expect(await run(teamOnly, makeAuth({ ...closed, granted: ["d-team"] }))).toEqual(["d-team"]);
    expect(await run(teamOnly, makeAuth(closed))).toEqual([]);
  });

  it("a signed-in caller without any dashboards rule sees what a visitor sees", async () => {
    const noRules = { type: "user" as const, id: "n", accessRules: [] };
    expect(await run(noRules, makeAuth())).toEqual(["g-public"]);
    // Switched off for visitors and not held: nothing.
    expect(await run(noRules, makeAuth({ anonymousRules: [] }))).toEqual([]);
    // Held by the caller: still allowed.
    expect(
      await run(
        { ...noRules, accessRules: ["dashboards.published.read"] },
        makeAuth({ anonymousRules: [] }),
      ),
    ).toEqual(["g-public"]);
  });

  it("anonymous visitors only see public dashboards", async () => {
    expect(await run(undefined, makeAuth())).toEqual(["g-public"]);
    expect(await run(undefined, makeAuth({ anonymousRules: [] }))).toEqual([]);
  });

  it("anonymous visitors never see a public dashboard of a private system", async () => {
    const privatePublic = [
      { id: "p", systemId: "s-priv", visibility: "public" as const, visibleRoleIds: [] },
    ];
    const world = createInheritanceWorld({
      childType: "dashboards.dashboard",
      kind: "configuration",
    });
    world.setLinks({ childId: "p", systemIds: ["s-priv"] });
    world.setSystemTuples({ systemId: "s-priv", tuples: [PRIVATE_MARKER] });
    const auth = {
      ...world.auth,
      getAnonymousAccessRules: async () => ["dashboards.published.read"],
    };
    expect(
      await filterDashboardsForCaller({ user: undefined, auth, rows: privatePublic }),
    ).toEqual([]);
  });

  it("service: everything", async () => {
    expect(await run({ type: "service" }, makeAuth())).toHaveLength(4);
  });
});

describe("resolveHomePins", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  const org = { id: "org" };

  it("shows the caller's own list in their order, skipping unreadable pins", () => {
    expect(
      resolveHomePins({ userList: ["b", "gone", "a"], globalIds: ["org"], readable: [a, b, org] }),
    ).toEqual({ source: "user", dashboards: [b, a], globalDashboards: [org] });
  });

  it("an EMPTY own list wins: no fallback to the default pins", () => {
    expect(
      resolveHomePins({ userList: [], globalIds: ["org"], readable: [org] }),
    ).toEqual({ source: "user", dashboards: [], globalDashboards: [org] });
  });

  it("an own list whose pins are all unreadable stays the user's (empty)", () => {
    expect(
      resolveHomePins({ userList: ["a"], globalIds: ["org"], readable: [org] }),
    ).toEqual({ source: "user", dashboards: [], globalDashboards: [org] });
  });

  it("without an own list, shows the readable default pins", () => {
    expect(
      resolveHomePins({ userList: null, globalIds: ["org", "a"], readable: [a, org] }),
    ).toEqual({ source: "global", dashboards: [org, a], globalDashboards: [org, a] });
  });

  it("shows nothing when there are no readable pins at all", () => {
    expect(resolveHomePins({ userList: null, globalIds: ["org"], readable: [] })).toEqual({
      source: "none",
      dashboards: [],
      globalDashboards: [],
    });
    expect(resolveHomePins({ userList: null, globalIds: [], readable: [] }).source).toBe("none");
  });
});

describe("unpinnableDashboardIds", () => {
  it("names every requested id that is missing or unreadable, once", () => {
    expect(
      unpinnableDashboardIds({ requestedIds: ["a", "x", "b", "x"], readable: [{ id: "a" }, { id: "b" }] }),
    ).toEqual(["x"]);
    expect(unpinnableDashboardIds({ requestedIds: [], readable: [] })).toEqual([]);
  });
});

describe("filterDashboardsForCaller during an auth outage", () => {
  const down = async (): Promise<never> => {
    throw new Error("auth down");
  };
  const auth = {
    getAnonymousAccessRules: async () => ["dashboards.dashboard.read-published"],
    listAccessibleObjectIds: down,
    filterPublicObjectIds: down,
  };
  const rows = [{ id: "d1", systemId: null, ...dash("public") }];

  it("throws, never an empty list", async () => {
    await expect(
      filterDashboardsForCaller({ user: { type: "user", id: "u", accessRules: ["*"] }, auth, rows }),
    ).rejects.toThrow("auth down");
    await expect(filterDashboardsForCaller({ user: undefined, auth, rows })).rejects.toThrow("auth down");
  });
});
