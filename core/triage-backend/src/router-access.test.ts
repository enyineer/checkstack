import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { GetIssuesOutput } from "@checkstack/triage-common";
import { createTriageRouter } from "./router";
import type { TriageService } from "./service";

/**
 * `triage.getIssues` / `getIssueCount` through the REAL contract middleware
 * (`parentRecord` on `catalog.system`), per kind of caller. This is what lets a
 * team member with a grant on a system (and no global rule) read the Home
 * queue and the system page header status, and what keeps systems they cannot
 * read out of the answer.
 */

const statuses = { s1: "down", s2: "degraded" } as const;

const issues: GetIssuesOutput = {
  groups: [],
  healthy: { count: 0, noData: 0 },
  totals: { issues: 0, systems: 0, folded: 0 },
  snoozed: 0,
  scope: "all",
  availableScopes: [{ id: "all", label: "All", order: 1000 }],
  scopeInfo: { id: "all", label: "All", summary: "Showing all systems" },
  checkedSources: [],
  earlySignals: null,
  outsideScope: null,
  spanningIssues: [],
  inaccessibleSources: [],
  failedSources: [],
  sourceLabels: {},
  generatedAt: "2026-12-09T00:00:00.000Z",
  systemStatuses: { ...statuses },
};

function build({
  user,
  teamGrants,
}: {
  user: AuthUser;
  /** Systems the caller's teams hold a read grant on. */
  teamGrants: string[];
}) {
  const getIssues = mock(async () => ({
    ...issues,
    systemStatuses: { ...statuses },
  }));
  const getIssueCount = mock(async () => ({
    unacknowledged: 2,
    total: 2,
    worstStatus: "down" as const,
    scope: "all" as const,
    systemStatuses: { ...statuses },
  }));
  const getMyTasks = mock(async () => ({
    tasks: [],
    systemTaskCounts: { s1: 1, s2: 2 },
    checkedSources: [],
    earlySignals: null,
    outsideScope: null,
    spanningIssues: [],
    inaccessibleSources: [],
    failedSources: [],
  }));
  const getWall = mock(async () => ({
    title: "All systems",
    generatedAt: "2026-12-09T00:00:00.000Z",
    window: { from: "2026-12-08T00:00:00.000Z", to: "2026-12-09T00:00:00.000Z", buckets: 1 },
    kpis: { down: 1, degraded: 1, maintenance: 0, up: 0, nodata: 0 },
    tiles: [],
    truncated: false,
    incomplete: false,
    systemStatuses: { ...statuses },
  }));
  const snooze = mock(async () => ({ snoozedUntil: "2026-12-09T01:00:00.000Z" }));
  const unsnooze = mock(async () => {});
  const router = createTriageRouter({
    service: {
      getIssues,
      getIssueCount,
      getMyTasks,
      getWall,
      snooze,
      unsnooze,
    } as unknown as TriageService,
    wallLinks: {} as never,
    probes: {} as never,
    resolveCreatorView: async () => ({}) as never,
    homePreferences: {} as never,
  });
  const base = createMockRpcContext();
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "triage" }),
    user,
    auth: {
      ...base.auth,
      listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) =>
        hasGlobalAccess
          ? objectIds
          : objectIds.filter((id) => teamGrants.includes(id)),
      hasAnyTypeGrant: async () => ({ hasGrant: teamGrants.length > 0 }),
      check: async ({ objectId, hasGlobalAccess }) => ({
        hasAccess: hasGlobalAccess || teamGrants.includes(objectId),
      }),
    },
  });
  return { router, context, getIssues, getMyTasks, getWall, snooze, unsnooze };
}

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});

describe("triage.getIssues access per kind of caller", () => {
  it("a global issues-rule holder who reads every system keeps every system", async () => {
    const { router, context } = build({
      user: user(["triage.issues.read", "catalog.system.read"]),
      teamGrants: [],
    });
    const out = await call(router.getIssues, {}, { context });
    expect(out.systemStatuses).toEqual(statuses);
  });

  it("a team member with a grant on one system (no global rules) is admitted and sees only that system", async () => {
    const { router, context, getIssues } = build({
      user: user([]),
      teamGrants: ["s1"],
    });
    const out = await call(router.getIssues, {}, { context });
    expect(getIssues).toHaveBeenCalled();
    expect(out.systemStatuses).toEqual({ s1: "down" });
  });

  it("a caller with neither the rule nor a team grant is refused", async () => {
    const { router, context } = build({ user: user([]), teamGrants: [] });
    await expect(call(router.getIssues, {}, { context })).rejects.toThrow();
  });

  it("getIssueCount admits the team member the same way", async () => {
    const { router, context } = build({ user: user([]), teamGrants: ["s2"] });
    const out = await call(router.getIssueCount, {}, { context });
    expect(out.systemStatuses).toEqual({ s2: "degraded" });

    const denied = build({ user: user([]), teamGrants: [] });
    await expect(
      call(denied.router.getIssueCount, {}, { context: denied.context }),
    ).rejects.toThrow();
  });
});

/**
 * Personal triage state (the task strip, the signed-in wall, snooze) follows
 * the same gate as the Home queue: a team member with a grant on a system and
 * no global rule may use it for the systems it can read.
 */
describe("triage personal state access per kind of caller", () => {
  it("getMyTasks admits a team member and strips systems it cannot read", async () => {
    const { router, context, getMyTasks } = build({ user: user([]), teamGrants: ["s2"] });
    const out = await call(router.getMyTasks, {}, { context });
    expect(getMyTasks).toHaveBeenCalled();
    expect(out.systemTaskCounts).toEqual({ s2: 2 });
  });

  it("getMyTasks keeps every system for a global holder and refuses a caller with neither", async () => {
    const global = build({
      user: user(["triage.issues.read", "catalog.system.read"]),
      teamGrants: [],
    });
    const out = await call(global.router.getMyTasks, {}, { context: global.context });
    expect(out.systemTaskCounts).toEqual({ s1: 1, s2: 2 });

    const denied = build({ user: user([]), teamGrants: [] });
    await expect(
      call(denied.router.getMyTasks, {}, { context: denied.context }),
    ).rejects.toThrow();
  });

  it("getWall admits a team member, strips unreadable systems and refuses a caller with neither", async () => {
    const { router, context } = build({ user: user([]), teamGrants: ["s1"] });
    const out = await call(router.getWall, {}, { context });
    expect(out.systemStatuses).toEqual({ s1: "down" });

    const denied = build({ user: user([]), teamGrants: [] });
    await expect(
      call(denied.router.getWall, {}, { context: denied.context }),
    ).rejects.toThrow();
  });

  it("snooze and unsnooze are allowed on a granted system only", async () => {
    const until = "2026-12-09T01:00:00.000Z";
    const { router, context, snooze, unsnooze } = build({
      user: user([]),
      teamGrants: ["s1"],
    });
    await call(router.snoozeSystem, { systemId: "s1", until }, { context });
    await call(router.unsnoozeSystem, { systemId: "s1" }, { context });
    expect(snooze).toHaveBeenCalledTimes(1);
    expect(unsnooze).toHaveBeenCalledTimes(1);

    await expect(
      call(router.snoozeSystem, { systemId: "s2", until }, { context }),
    ).rejects.toThrow();
    expect(snooze).toHaveBeenCalledTimes(1);
  });

  it("snooze is allowed for a global holder and refused for a caller with neither", async () => {
    const until = "2026-12-09T01:00:00.000Z";
    const global = build({
      user: user(["triage.issues.read", "catalog.system.read"]),
      teamGrants: [],
    });
    await call(global.router.snoozeSystem, { systemId: "s2", until }, { context: global.context });
    expect(global.snooze).toHaveBeenCalledTimes(1);

    const denied = build({ user: user([]), teamGrants: [] });
    await expect(
      call(denied.router.snoozeSystem, { systemId: "s1", until }, { context: denied.context }),
    ).rejects.toThrow();
    expect(denied.snooze).not.toHaveBeenCalled();
  });
});
