import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { ProblemsApi } from "@checkstack/problems-common";
import { TriageApi, triageAccess } from "@checkstack/triage-common";
import {
  GlobalScopeContext,
  type GlobalScopeController,
} from "@checkstack/frontend-api";
import { makeIssuesOutput } from "../testing/fixtures";
import { HomeTriagePage } from "./HomeTriagePage";

afterEach(() => cleanup());

const signedIn = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({
    isPending: false,
    data: {
      session: {
        id: "s1",
        userId: "u1",
        token: "t",
        expiresAt: new Date("2030-01-01T00:00:00Z"),
      },
      user: { id: "u1", email: "u1@example.com", name: "U1" },
    },
  }),
});

const noTasks = {
  tasks: [],
  systemTaskCounts: {},
  checkedSources: [],
  inaccessibleSources: [],
  failedSources: [],
};

const noop = () => {};
const at = new Date("2026-12-08T12:00:00Z");
const scopeController: GlobalScopeController = {
  scope: {
    environmentId: undefined,
    defaultEnvironmentId: undefined,
    timeRange: { from: "now-24h", to: "now" },
    resolved: { start: at, end: at },
    refreshSeconds: 0,
    now: at,
    paused: undefined,
    explicit: { environment: false, timeRange: false, refresh: false },
    setEnvironment: noop,
    setTimeRange: noop,
    setRefresh: noop,
    pause: noop,
    resume: noop,
    refresh: noop,
  },
  setPageDefaults: noop,
  reportDefaultEnvironment: noop,
};

/** Home as the shell mounts it (inside the global scope). */
const home = (
  <GlobalScopeContext.Provider value={scopeController}>
    <HomeTriagePage />
  </GlobalScopeContext.Provider>
);

const issuesRule = triageAccess.issues.qualifiedId;

const problemsApi = mockApi(ProblemsApi, {
  listProblems: async () => ({ total: 0, problems: [] }),
});

describe("Home triage queue", () => {
  it("shows a failed issues read as an error, never as all clear", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => ({ scope: null, saved: false }),
          getMyTasks: async () => noTasks,
          getIssues: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load open problems")).toBeTruthy();
    expect(view.queryByText("All systems up")).toBeNull();
    expect(view.queryByText("No problems found")).toBeNull();
  });

  it("shows the all-clear only for a ready, empty answer", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => ({ scope: null, saved: false }),
          getMyTasks: async () => noTasks,
          getIssues: async () =>
            makeIssuesOutput({ groups: [], healthy: { count: 3 } }),
        }),
      ],
    });
    expect(await view.findByText("All systems up")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read the queue", async () => {
    const view = await renderPlugin({
      ui: home,
      as: guestPersona(),
      overrides: [provideApi(authApiRef, defaultAuthApi)],
      apis: [mockApi(TriageApi, {})],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByRole("heading", { name: "Needs attention" })).toBeNull();
    expect(view.calls.filter((call) => call.procedure === "getIssues")).toEqual([]);
  });
});
