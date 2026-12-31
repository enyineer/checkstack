import "@checkstack/test-utils-frontend/setup";
import { testPluginMetadata } from "@checkstack/common";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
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
import { TriageApi, TriageNoSystemsSlot, triageAccess } from "@checkstack/triage-common";
import {
  GlobalScopeContext,
  createFrontendPlugin,
  createSlotExtension,
  useHomeAttention,
  useHomeTopSettled,
  type GlobalScopeController,
} from "@checkstack/frontend-api";
import { makeGroup, makeIssuesOutput } from "../testing/fixtures";
import { HomeStateReporter } from "../components/HomeStateReporter";
import { HomeTriagePage } from "./HomeTriagePage";

beforeEach(() => hostPluginRegistry.reset());
afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
});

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
const AttentionProbe = () => {
  const attention = useHomeAttention();
  const settled = useHomeTopSettled();
  return (
    <>
      <p data-testid="attention">{`${attention.red}/${attention.loaded}`}</p>
      <p data-testid="settled">{String(settled)}</p>
    </>
  );
};

const home = (
  <GlobalScopeContext.Provider value={scopeController}>
    <HomeTriagePage />
    <AttentionProbe />
  </GlobalScopeContext.Provider>
);

const noPreferences = {
  scope: null,
  hiddenSections: [],
  lastVisitAt: null,
  saved: false,
};

const issuesRule = triageAccess.issues.qualifiedId;

const problemsApi = mockApi(ProblemsApi, {
  listProblems: async () => ({ total: 0, problems: [] }),
});

describe("Home triage queue", () => {
  it("says 'couldn\'t check' at the first failed read, with a way to try again, never zeros or all clear", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          getIssues: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Couldn't check, trying again")).toBeTruthy();
    expect(view.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(view.queryByRole("group", { name: "Health verdict" })).toBeNull();
    expect(view.queryByText(/systems you can see are up/)).toBeNull();
    expect(view.queryByText("No problems found")).toBeNull();
    // Nothing is loading any more, so no placeholder stays by the title.
    expect(view.queryByTestId("home-scope-loading")).toBeNull();
    // An unknown answer does not collapse the lower band.
    expect(view.getByTestId("attention").textContent).toBe("false/false");
    // ... but a failed read IS settled: the lower band must not wait forever.
    expect(view.getByTestId("settled").textContent).toBe("true");
  });

  it("keeps the header and the queue's frames, with no empty state or spinner, while the first answer is pending", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          // Never answers: the page stays in its loading state.
          getIssues: () => new Promise(() => {}),
        }),
      ],
    });
    // The page title and the verdict frame are there before any data.
    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Home");
    expect(view.getByRole("status", { name: "Checking health" })).toBeTruthy();
    // The facts line and the scope switch are frames, so filling them in
    // does not push the queue down; nothing claims an answer.
    expect(view.container.querySelector(".h-5 .h-3\\.5")).toBeTruthy();
    expect(view.queryByText("No problems found")).toBeNull();
    expect(view.queryByText(/systems you can see are up/)).toBeNull();
    expect(view.queryByText("No systems yet")).toBeNull();
    expect(view.queryByRole("progressbar")).toBeNull();
    expect(view.getByTestId("attention").textContent).toBe("false/false");
    // The shell keeps the lower band back while the first answer is pending.
    expect(view.getByTestId("settled").textContent).toBe("false");
  });

  it("shows the all-clear only for a ready, complete, empty answer", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          getIssues: async () =>
            makeIssuesOutput({ groups: [], healthy: { count: 3, noData: 0 } }),
        }),
      ],
    });
    expect(await view.findByText("All 3 systems you can see are up")).toBeTruthy();
    expect(view.getByTestId("attention").textContent).toBe("false/true");
  });

  it("is never green when a source could not be checked, and says so plainly", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          getIssues: async () =>
            makeIssuesOutput({
              groups: [],
              healthy: { count: 12, noData: 0 },
              inaccessibleSources: ["anomaly"],
              failedSources: ["traces"],
              sourceLabels: { anomaly: "Anomalies", traces: "Traces" },
            }),
        }),
      ],
    });
    expect(
      await view.findByText("No problems found in what could be checked"),
    ).toBeTruthy();
    expect(view.queryByText(/systems you can see are up/)).toBeNull();
    expect(view.getByText("Anomalies are hidden by your role")).toBeTruthy();
    expect(view.getByText("ask an admin")).toBeTruthy();
    expect(view.getByText("Traces could not be checked")).toBeTruthy();
    expect(view.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("reports red to the shell for a Down system and shows the verdict sentence", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          getIssues: async () =>
            makeIssuesOutput({ groups: [makeGroup()], healthy: { count: 11, noData: 0 } }),
        }),
      ],
    });
    const bar = await view.findByRole("group", { name: "Health verdict" });
    expect(bar.textContent).toContain("1 system down");
    expect(bar.textContent).toContain("11Up");
    expect(view.getByTestId("attention").textContent).toBe("true/true");
    expect(view.getByTestId("settled").textContent).toBe("true");
    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Home");
    expect(view.getByText("Showing all systems (12)")).toBeTruthy();
    // One scope only: nothing to switch.
    expect(view.queryByRole("radiogroup", { name: "Scope" })).toBeNull();
    // The freshness lives once, in the top bar, not in the page header.
    expect(view.queryByText(/Updated/)).toBeNull();
  });

  it("retries a failed read from the bar", async () => {
    let calls = 0;
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          getIssues: async () => {
            calls += 1;
            if (calls === 1) throw new Error("boom");
            return makeIssuesOutput({ groups: [], healthy: { count: 2, noData: 0 } });
          },
        }),
      ],
    });
    fireEvent.click(await view.findByRole("button", { name: "Try again" }));
    expect(await view.findByText("All 2 systems you can see are up")).toBeTruthy();
  });

  it("keeps a row the user closed closed after a failed read swaps the queue out and back", async () => {
    // One system (<= 2 rows start expanded). The user closes it; switching the
    // scope then fails once, which replaces the whole queue with the error
    // frame. After that the queue is a NEW component: the user's choice must
    // survive it (it used to reset, so the row re-opened and "could not be
    // closed").
    const one = makeIssuesOutput({
      groups: [makeGroup()],
      availableScopes: [
        { id: "catalog.teams", label: "My teams", order: 20 },
        { id: "all", label: "All", order: 1000 },
      ],
    });
    let networkDown = false;
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => noPreferences,
          setHomePreferences: async () => noPreferences,
          getMyTasks: async () => noTasks,
          getIssues: async ({ scope }) => {
            if (networkDown) throw new Error("flaky network");
            return { ...one, scope: scope ?? "all" };
          },
        }),
      ],
    });
    const chevron = async () =>
      view.findByRole("button", { name: /details of checkout-api/ });
    expect((await chevron()).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(await chevron());
    expect((await chevron()).getAttribute("aria-expanded")).toBe("false");

    networkDown = true;
    fireEvent.click(view.getByRole("radio", { name: "My teams" }));
    const retry = await view.findByRole("button", { name: "Try again" });
    expect(view.queryByRole("button", { name: /details of checkout-api/ })).toBeNull();
    networkDown = false;
    fireEvent.click(retry);
    expect((await chevron()).getAttribute("aria-expanded")).toBe("false");
  });

  describe("a fresh instance (no systems)", () => {
    const renderEmpty = () =>
      renderPlugin({
        ui: home,
        as: userPersona({ rules: [issuesRule] }),
        overrides: [signedIn],
        apis: [
          problemsApi,
          mockApi(TriageApi, {
            getHomePreferences: async () => noPreferences,
            getMyTasks: async () => noTasks,
            getIssues: async () =>
              makeIssuesOutput({ groups: [], healthy: { count: 0, noData: 0 } }),
          }),
        ],
      });

    it("starts with the catalog's welcome and no verdict, count or zero", async () => {
      hostPluginRegistry.register(
        createFrontendPlugin({
          metadata: testPluginMetadata({ pluginId: "welcome" }),
          extensions: [
            createSlotExtension(TriageNoSystemsSlot, {
              id: "welcome.card",
              component: () => <p>Welcome to Checkstack</p>,
            }),
          ],
        }),
      );
      const view = await renderEmpty();
      expect(await view.findByText("Welcome to Checkstack")).toBeTruthy();
      expect(view.queryByRole("group", { name: "Health verdict" })).toBeNull();
      expect(view.container.textContent).not.toMatch(/\b0\b/);
      expect(view.queryByText(/No systems yet/)).toBeNull();
    });

    it("says it in one line when no plugin fills the welcome", async () => {
      const view = await renderEmpty();
      expect(await view.findByText(/No systems yet/)).toBeTruthy();
      expect(view.queryByRole("group", { name: "Health verdict" })).toBeNull();
    });
  });

  it("settles when every read fails: no request storm, and the error stays (LATE-8)", async () => {
    const fail = async () => {
      throw new Error("backend down");
    };
    const view = await renderPlugin({
      ui: (
        <>
          <HomeStateReporter />
          {home}
        </>
      ),
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        mockApi(ProblemsApi, { listProblems: fail }),
        mockApi(TriageApi, {
          getHomePreferences: fail,
          recordHomeVisit: fail,
          getMyTasks: fail,
          getIssues: fail,
        }),
      ],
    });
    expect(await view.findByText("Couldn't check, trying again")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const sent = view.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(view.calls.length).toBe(sent);
    expect(view.getByText("Couldn't check, trying again")).toBeTruthy();
    expect(view.getByRole("button", { name: "Try again" })).toBeTruthy();
    // One try each: the bar never waits for silent retries.
    expect(view.calls.filter((call) => call.procedure === "getIssues")).toHaveLength(1);
  });

  it("loads the list in the default scope when only the preferences fail", async () => {
    const view = await renderPlugin({
      ui: home,
      as: userPersona({ rules: [issuesRule] }),
      overrides: [signedIn],
      apis: [
        problemsApi,
        mockApi(TriageApi, {
          getHomePreferences: async () => {
            throw new Error("boom");
          },
          getMyTasks: async () => noTasks,
          getIssues: async ({ scope }) => {
            expect(scope).toBeUndefined();
            return makeIssuesOutput({ groups: [makeGroup()] });
          },
        }),
      ],
    });
    expect(await view.findByRole("link", { name: "checkout-api" })).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read the queue", async () => {
    const view = await renderPlugin({
      ui: home,
      as: guestPersona(),
      overrides: [provideApi(authApiRef, defaultAuthApi)],
      apis: [mockApi(TriageApi, {})],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByRole("heading", { name: "Home" })).toBeNull();
    expect(view.calls.filter((call) => call.procedure === "getIssues")).toEqual([]);
    // A refused read is settled too (the open-problems section takes over).
    expect(view.getByTestId("settled").textContent).toBe("true");
  });
});
