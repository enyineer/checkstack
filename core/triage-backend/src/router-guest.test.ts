import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { GetIssuesOutput } from "@checkstack/triage-common";
import { createTriageRouter } from "./router";
import type { TriageService } from "./service";
import { isGuestPrincipal } from "@checkstack/triage-backend-api";

/**
 * `getIssues` / `getIssueCount` are public: an anonymous visitor is served the
 * guest view only when the Anonymous role holds the issues rule, and a signed-in
 * caller keeps their own principal. Per-user procedures stay signed-in only.
 */

const emptyIssues: GetIssuesOutput = {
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
  systemStatuses: {},
};

function build({ anonymousRules }: { anonymousRules: string[] }) {
  const getIssues = mock(
    async (_args: { principal: AuthUser }) => emptyIssues,
  );
  const getIssueCount = mock(async (_args: { principal: AuthUser }) => ({
    unacknowledged: 0,
    total: 0,
    worstStatus: null,
    scope: "all" as const,
    systemStatuses: {},
  }));
  const getMyTasks = mock(async () => ({
    tasks: [],
    inaccessibleSources: [],
    failedSources: [],
    sourceLabels: {},
  }));
  const router = createTriageRouter({
    service: { getIssues, getIssueCount, getMyTasks } as unknown as TriageService,
    wallLinks: {} as never,
    probes: {} as never,
    resolveCreatorView: async () => ({}) as never,
    homePreferences: {} as never,
  });
  const base = createMockRpcContext();
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "triage" }),
    user: undefined,
    auth: {
      ...base.auth,
      getAnonymousAccessRules: mock(async () => anonymousRules),
    },
  });
  return { router, context, getIssues, getIssueCount, getMyTasks };
}

describe("triage.getIssues for an anonymous visitor", () => {
  it("is allowed when the Anonymous role holds the issues rule, and reads as the guest", async () => {
    const { router, context, getIssues } = build({
      anonymousRules: ["triage.issues.read"],
    });
    await call(router.getIssues, {}, { context });
    const principal = getIssues.mock.calls[0]?.[0].principal;
    expect(principal && isGuestPrincipal(principal)).toBe(true);
    expect(principal).toMatchObject({ accessRules: ["triage.issues.read"] });
  });

  it("is denied when the Anonymous role lacks the issues rule", async () => {
    const { router, context, getIssues } = build({ anonymousRules: [] });
    await expect(call(router.getIssues, {}, { context })).rejects.toThrow();
    expect(getIssues).not.toHaveBeenCalled();
  });

  it("getIssueCount follows the same gate", async () => {
    const allowed = build({ anonymousRules: ["triage.issues.read"] });
    await call(allowed.router.getIssueCount, {}, { context: allowed.context });
    const principal = allowed.getIssueCount.mock.calls[0]?.[0].principal;
    expect(principal && isGuestPrincipal(principal)).toBe(true);

    const denied = build({ anonymousRules: [] });
    await expect(
      call(denied.router.getIssueCount, {}, { context: denied.context }),
    ).rejects.toThrow();
    expect(denied.getIssueCount).not.toHaveBeenCalled();
  });

  it("a signed-in caller keeps their own principal", async () => {
    const { router, context, getIssues } = build({ anonymousRules: [] });
    const user: AuthUser = {
      type: "user",
      id: "u1",
      accessRules: ["triage.issues.read"],
    };
    await call(router.getIssues, {}, { context: { ...context, user } });
    expect(getIssues.mock.calls[0]?.[0].principal).toBe(user);
  });

  it("personal reads (my tasks) stay closed to anonymous callers even when they may see issues", async () => {
    const { router, context, getMyTasks } = build({
      anonymousRules: ["triage.issues.read"],
    });
    await expect(call(router.getMyTasks, {}, { context })).rejects.toThrow();
    expect(getMyTasks).not.toHaveBeenCalled();
  });
});
