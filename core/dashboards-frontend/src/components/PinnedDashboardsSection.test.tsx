import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
import { dashboardsAccess, type DashboardSummary } from "@checkstack/dashboards-common";

// Snapshot the real module before mocking so it can be restored.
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
  useKioskMode: () => ({ active: false }),
}));

// The dashboard canvas is heavy and irrelevant here.
mock.module("./DashboardView", () => ({
  DashboardView: ({ dashboard }: { dashboard: { id: string } }) => (
    <div data-testid={`grid-${dashboard.id}`} />
  ),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { PinnedDashboardsSection } = await import("./PinnedDashboardsSection");

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;
const READ = ruleId(dashboardsAccess.dashboard.read);
const HOME = ruleId(dashboardsAccess.home);

const summary = (id: string, title: string): DashboardSummary => ({
  id,
  systemId: null,
  title,
  description: null,
  tags: [],
  visibility: "authenticated",
  visibleRoleIds: [],
  panelCount: 2,
  createdBy: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});
const api = summary("a", "API");
const db = summary("b", "Database");
const edge = summary("c", "Edge");

function renderSection() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <PinnedDashboardsSection />
      </ToastProvider>
    </MemoryRouter>,
  );
}

/** Pick a dashboard in the dialog's ResourcePicker by its name. */
async function pickDashboard(name: string) {
  const input = within(document.body).getByRole("combobox", { name: "Dashboards to pin" });
  act(() => {
    fireEvent.focus(input);
  });
  const option = await waitFor(() => within(document.body).getByRole("option", { name }));
  fireEvent.click(option);
}

const pinCalls = () =>
  harness.calls.filter((c) => c.procedure.endsWith("HomePins")).map((c) => [c.procedure, c.input]);

describe("PinnedDashboardsSection", () => {
  beforeEach(() => {
    harness.reset();
    signedIn = true;
    harness.hold([READ]);
  });

  it("renders nothing for a guest", () => {
    signedIn = false;
    const { container } = renderSection();
    expect(container.textContent).toBe("");
  });

  it("shows the quiet empty state by default and pins picked dashboards", async () => {
    harness.setQueryData({
      "dashboards.getHomePins": { source: "none", dashboards: [], globalDashboards: [] },
      "dashboards.listDashboards": { dashboards: [api, db] },
    });
    const { getByText, getByRole } = renderSection();
    expect(getByText("Your dashboards")).toBeTruthy();
    expect(getByText("Add a dashboard to your home")).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Add dashboard" }));
    await pickDashboard("Database");
    await pickDashboard("API");
    fireEvent.click(getByRole("button", { name: "Pin 2 dashboards" }));
    await waitFor(() =>
      expect(pinCalls()).toEqual([["setMyHomePins", { dashboardIds: ["b", "a"] }]]),
    );
  });

  it("with no dashboard at all, points to Dashboards instead of Pin for everyone", () => {
    // Regression (UX critic M2): a fresh install offered "Pin for everyone..."
    // and "Add dashboard" with nothing to pin.
    harness.hold([READ, HOME]);
    harness.setQueryData({
      "dashboards.getHomePins": { source: "none", dashboards: [], globalDashboards: [] },
      "dashboards.listDashboards": { dashboards: [] },
    });
    const { getByText, queryByRole } = renderSection();
    expect(getByText("No dashboards yet")).toBeTruthy();
    expect(queryByRole("button", { name: "Pin for everyone…" })).toBeNull();
    expect(queryByRole("button", { name: "Add dashboard" })).toBeNull();
  });

  it("offers no empty state to a user who can open no dashboards", () => {
    harness.hold([]);
    harness.setQueryData({
      "dashboards.getHomePins": { source: "none", dashboards: [], globalDashboards: [] },
    });
    const { container } = renderSection();
    expect(container.textContent).toBe("");
  });

  it("renders each pin with Open, and reorders and unpins through setMyHomePins", async () => {
    harness.setQueryData({
      "dashboards.getHomePins": { source: "user", dashboards: [api, db, edge], globalDashboards: [] },
      // The fake answers every getDashboard with the same dashboard.
      "dashboards.getDashboard": { id: "loaded" },
    });
    const { getAllByTestId, getByRole, getAllByRole } = renderSection();
    // Each pin renders its grid inline, in order.
    expect(getAllByTestId("grid-loaded")).toHaveLength(3);
    expect(getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual([
      "API",
      "Database",
      "Edge",
    ]);
    expect(getAllByRole("link", { name: /Open/ })[0]?.getAttribute("href")).toContain("/a");
    expect(getByRole("button", { name: "Move API up" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(getByRole("button", { name: "Move Edge up" }));
    await waitFor(() => expect(pinCalls()).toHaveLength(1));
    const [unpinTarget] = getAllByRole("button", { name: "Unpin" });
    fireEvent.click(unpinTarget!);
    await waitFor(() =>
      expect(pinCalls()).toEqual([
        ["setMyHomePins", { dashboardIds: ["a", "c", "b"] }],
        ["setMyHomePins", { dashboardIds: ["b", "c"] }],
      ]),
    );
    expect(getByRole("button", { name: "Add another dashboard" })).toBeTruthy();
  });

  it("says quietly when the pins are the default for everyone; editing makes them the user's own", async () => {
    harness.setQueryData({
      "dashboards.getHomePins": { source: "global", dashboards: [api, db], globalDashboards: [api, db] },
    });
    const { getByText, getAllByRole, queryByRole } = renderSection();
    expect(getByText("Pinned for everyone by your admins")).toBeTruthy();
    // Nothing of their own to reset yet, and no rule to edit the default.
    expect(queryByRole("button", { name: "Reset to the default" })).toBeNull();
    expect(queryByRole("button", { name: /Pin for everyone/ })).toBeNull();
    fireEvent.click(getAllByRole("button", { name: "Unpin" })[1]!);
    await waitFor(() =>
      expect(pinCalls()).toEqual([["setMyHomePins", { dashboardIds: ["a"] }]]),
    );
  });

  it("lets a user with their own list reset to the default", async () => {
    harness.setQueryData({
      "dashboards.getHomePins": { source: "user", dashboards: [], globalDashboards: [api] },
    });
    const { getByRole } = renderSection();
    fireEvent.click(getByRole("button", { name: "Reset to the default" }));
    await waitFor(() => expect(pinCalls()).toEqual([["resetMyHomePins", {}]]));
  });

  it("offers Pin for everyone only to holders of the home rule", async () => {
    harness.hold([READ, HOME]);
    harness.setQueryData({
      "dashboards.getHomePins": { source: "global", dashboards: [api], globalDashboards: [api] },
      "dashboards.listDashboards": { dashboards: [api, db] },
    });
    const { getByRole } = renderSection();
    fireEvent.click(getByRole("button", { name: "Pin for everyone…" }));
    await waitFor(() => getByRole("button", { name: "Add dashboards" }));
    fireEvent.click(getByRole("button", { name: "Remove" }));
    fireEvent.click(getByRole("button", { name: "Add dashboards" }));
    await pickDashboard("Database");
    fireEvent.click(getByRole("button", { name: "Pin dashboard" }));
    await waitFor(() => getByRole("button", { name: "Save" }));
    fireEvent.click(getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(pinCalls()).toEqual([["setGlobalHomePins", { dashboardIds: ["b"] }]]),
    );
  });
});
