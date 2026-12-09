import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
import { dashboardsAccess } from "@checkstack/dashboards-common";

// Snapshot the real modules before mocking so they can be restored.
const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
  useKioskMode: () => ({ active: false }),
}));

// The dashboard canvas is heavy and irrelevant here: expose what the page
// decided (may the viewer edit the home layout, is the home menu offered).
mock.module("../components/DashboardView", () => ({
  DashboardView: ({
    canEdit,
    extraActions,
  }: {
    canEdit: boolean;
    extraActions?: React.ReactNode;
  }) => (
    <div>
      <span data-testid="can-edit">{String(canEdit)}</span>
      {extraActions}
    </div>
  ),
}));
mock.module("../components/HomeMenu", () => ({
  HomeMenu: () => <span data-testid="home-menu" />,
}));
mock.module("../hooks/widgets", () => ({
  useDashboardWidgets: () => new Map(),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { HomePage } = await import("./HomePage");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const READ = ruleId(dashboardsAccess.dashboard.read);
const BUILD = ruleId(dashboardsAccess.dashboard.manage);
const HOME = ruleId(dashboardsAccess.home);

function renderHome() {
  return render(
    <ToastProvider>
      <HomePage viewSwitch={null} />
    </ToastProvider>,
  );
}

describe("HomePage: organization home needs the home rule", () => {
  beforeEach(() => {
    harness.reset();
    harness.setQueryData({ "dashboards.getHomeDashboard": { dashboard: null } });
  });

  it("offers no home menu and no editing to a visitor without the read rule", () => {
    harness.hold([]);
    const { getByTestId, queryByTestId } = renderHome();
    expect(queryByTestId("home-menu")).toBeNull();
    expect(getByTestId("can-edit").textContent).toBe("false");
  });

  it("offers the home menu but no editing to a reader", () => {
    harness.hold([READ]);
    const { getByTestId, queryByTestId } = renderHome();
    expect(queryByTestId("home-menu")).not.toBeNull();
    expect(getByTestId("can-edit").textContent).toBe("false");
  });

  it("keeps editing off for a dashboard builder without the home rule", () => {
    harness.hold([READ, BUILD]);
    const { getByTestId } = renderHome();
    expect(getByTestId("can-edit").textContent).toBe("false");
  });

  it("lets the holder of the home rule and the build rule edit the home layout", () => {
    harness.hold([READ, BUILD, HOME]);
    const { getByTestId } = renderHome();
    expect(getByTestId("can-edit").textContent).toBe("true");
  });
});
