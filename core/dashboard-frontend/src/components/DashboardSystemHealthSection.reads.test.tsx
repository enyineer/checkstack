import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
  type MockApi,
  type Persona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { AuthApi } from "@checkstack/auth-common";
import {
  TriageApi,
  triageAccess,
  type GetIssuesOutput,
} from "@checkstack/triage-common";
import { DashboardSystemHealthSection } from "./DashboardSystemHealthSection";

afterEach(() => cleanup());

const READER = () => userPersona({ rules: [triageAccess.issues.qualifiedId] });

const issues = (overrides: Partial<GetIssuesOutput> = {}): GetIssuesOutput => ({
  groups: [],
  healthy: { count: 3, noData: 0 },
  totals: { issues: 0, systems: 0, folded: 0 },
  snoozed: 0,
  scope: "all",
  availableScopes: [{ id: "all", label: "All", order: 0 }],
  scopeInfo: { id: "all", label: "All", summary: "Showing every system you can read." },
  checkedSources: ["healthcheck"],
  earlySignals: null,
  outsideScope: null,
  spanningIssues: [],
  inaccessibleSources: [],
  failedSources: [],
  generatedAt: new Date(0).toISOString(),
  systemStatuses: {},
  ...overrides,
});

const triage = (answer: () => Promise<GetIssuesOutput>) =>
  mockApi(TriageApi, { getIssues: answer });

/** The section's granted-rules lookup (`useAccessRules`) needs a session. */
const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false, data: undefined }),
});
const auth = mockApi(AuthApi, {
  getMyAccessRules: async () => ({
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
  }),
});

const render = ({ as, apis }: { as: Persona; apis: MockApi[] }) =>
  renderPlugin({
    ui: <DashboardSystemHealthSection />,
    as,
    apis: [...apis, auth],
    overrides: [session],
  });

const triageCalls = (calls: { pluginId: string; procedure: string }[]) =>
  calls.filter((c) => c.pluginId === TriageApi.pluginId && c.procedure === "getIssues");

describe("DashboardSystemHealthSection reads", () => {
  it("shows a failed issues read as an error, never as all clear", async () => {
    const view = await render({
      as: READER(),
      apis: [
        triage(async () => {
          throw new Error("backend down");
        }),
      ],
    });
    expect(await view.findByText(/^Could not load the system health\./)).toBeTruthy();
    expect(view.queryByText("All clear")).toBeNull();
    expect(view.queryByText(/Nothing to show/)).toBeNull();
  });

  it("says all clear for a complete, ready result with no problems", async () => {
    const view = await render({
      as: READER(),
      apis: [triage(async () => issues())],
    });
    expect(await view.findByText("All clear")).toBeTruthy();
  });

  it("does not say all clear when a source could not be checked", async () => {
    const view = await render({
      as: READER(),
      apis: [
        triage(async () =>
          issues({
            healthy: { count: null, noData: 0 },
            failedSources: ["slo"],
            sourceLabels: { slo: "SLOs" },
          }),
        ),
      ],
    });
    expect(await view.findByText(/Not checked \(could not be read: SLOs\)/)).toBeTruthy();
    expect(view.queryByText("All clear")).toBeNull();
    expect(view.queryByText(/Nothing to show/)).toBeNull();
  });

  it("renders nothing and fires no read for a caller who may not see issues", async () => {
    for (const as of [guestPersona(), userPersona({ rules: [] })]) {
      const view = await render({ as, apis: [triage(async () => issues())] });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(view.queryByText("System health")).toBeNull();
      expect(triageCalls(view.calls)).toHaveLength(0);
      cleanup();
    }
  });
});
