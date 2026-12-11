import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
import { dashboardsAccess } from "@checkstack/dashboards-common";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();
let signedIn = true;

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: (ref: { id: string }) => {
    const api = harness.useApi(ref);
    if (ref.id !== "core.access" || typeof api !== "object" || api === null) return api;
    return {
      ...api,
      useIsAuthenticated: () => ({ loading: false, isAuthenticated: signedIn }),
    };
  },
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { HomePinMenu } = await import("./HomePinMenu");

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;
const READ = ruleId(dashboardsAccess.dashboard.read);
const HOME = ruleId(dashboardsAccess.home);
const pins = (dashboards: string[], globalDashboards: string[] = []) => ({
  "dashboards.getHomePins": {
    source: "user",
    dashboards: dashboards.map((id) => ({ id })),
    globalDashboards: globalDashboards.map((id) => ({ id })),
  },
});

function renderMenu() {
  return render(
    <ToastProvider>
      <HomePinMenu dashboardId="d" />
    </ToastProvider>,
  );
}

const pinCalls = () =>
  harness.calls.filter((c) => c.procedure.endsWith("HomePins")).map((c) => [c.procedure, c.input]);

describe("HomePinMenu", () => {
  beforeEach(() => {
    harness.reset();
    signedIn = true;
    harness.hold([READ]);
  });

  it("renders nothing for a guest", () => {
    signedIn = false;
    const { container } = renderMenu();
    expect(container.textContent).toBe("");
  });

  it("pins the dashboard after the existing pins", async () => {
    harness.setQueryData(pins(["a"]));
    const { getByRole, getByText, queryByText } = renderMenu();
    fireEvent.click(getByRole("button", { name: "Pin" }));
    await waitFor(() => getByText("Pin to home"));
    // Without the home rule there is no "for everyone".
    expect(queryByText("Pin for everyone")).toBeNull();
    fireEvent.click(getByText("Pin to home"));
    await waitFor(() =>
      expect(pinCalls()).toEqual([["setMyHomePins", { dashboardIds: ["a", "d"] }]]),
    );
  });

  it("unpins a pinned dashboard", async () => {
    harness.setQueryData(pins(["d", "a"]));
    const { getByRole, getByText } = renderMenu();
    fireEvent.click(getByRole("button", { name: "Pinned" }));
    await waitFor(() => getByText("Unpin from home"));
    fireEvent.click(getByText("Unpin from home"));
    await waitFor(() =>
      expect(pinCalls()).toEqual([["setMyHomePins", { dashboardIds: ["a"] }]]),
    );
  });

  it("lets a holder of the home rule pin it for everyone", async () => {
    harness.hold([READ, HOME]);
    harness.setQueryData(pins([], ["x"]));
    const { getByRole, getByText } = renderMenu();
    fireEvent.click(getByRole("button", { name: "Pin" }));
    await waitFor(() => getByText("Pin for everyone"));
    fireEvent.click(getByText("Pin for everyone"));
    await waitFor(() =>
      expect(pinCalls()).toEqual([["setGlobalHomePins", { dashboardIds: ["x", "d"] }]]),
    );
  });
});
