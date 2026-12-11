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
  healthy: { count: 0 },
  totals: { issues: 0, systems: 0, folded: 0 },
  snoozed: 0,
  scope: "all",
  availableScopes: ["all"],
  checkedSources: [],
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
  const router = createTriageRouter({
    service: { getIssues, getIssueCount } as unknown as TriageService,
    wallLinks: {} as never,
    probes: {} as never,
    resolveCreatorView: async () => ({}) as never,
    homePreferences: {} as never,
  });
  const base = createMockRpcContext();
  const context = createMockRpcContext({
    pluginMetadata: { pluginId: "triage" },
    user,
    auth: {
      ...base.auth,
      listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) =>
        hasGlobalAccess
          ? objectIds
          : objectIds.filter((id) => teamGrants.includes(id)),
      hasAnyTypeGrant: async () => ({ hasGrant: teamGrants.length > 0 }),
    },
  });
  return { router, context, getIssues };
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
