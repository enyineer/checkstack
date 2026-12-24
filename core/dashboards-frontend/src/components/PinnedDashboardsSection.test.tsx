import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
  type Persona,
  type RecordedRpcCall,
} from "@checkstack/test-utils-frontend";
import {
  DashboardsApi,
  dashboardsAccess,
  type DashboardSummary,
  type HomePins,
} from "@checkstack/dashboards-common";

// The dashboard canvas is heavy and irrelevant here.
mock.module("./DashboardView", () => ({
  DashboardView: ({ dashboard }: { dashboard: { id: string } }) => (
    <div data-testid={`grid-${dashboard.id}`} />
  ),
}));

const { PinnedDashboardsSection } = await import("./PinnedDashboardsSection");

afterEach(() => cleanup());

const READ = dashboardsAccess.dashboard.read.qualifiedId;
const HOME = dashboardsAccess.home.qualifiedId;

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

const NO_PINS: HomePins = { source: "none", dashboards: [], globalDashboards: [] };

function dashboardsApi({
  pins = NO_PINS,
  list = [],
  failPins = false,
}: {
  pins?: HomePins;
  list?: DashboardSummary[];
  failPins?: boolean;
}) {
  return mockApi(DashboardsApi, {
    getHomePins: async () => {
      if (failPins) throw new Error("backend down");
      return pins;
    },
    listDashboards: async () => ({ dashboards: list }),
    getDashboard: async ({ id }) => ({
      ...summary(id, id),
      panels: [],
      settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
    }),
    setMyHomePins: async () => ({ success: true }),
    resetMyHomePins: async () => ({ success: true }),
    setGlobalHomePins: async () => ({ success: true }),
  });
}

async function renderSection({
  as = userPersona({ rules: [READ] }),
  collapsed = false,
  ...api
}: Parameters<typeof dashboardsApi>[0] & { as?: Persona; collapsed?: boolean }) {
  return renderPlugin({
    ui: <PinnedDashboardsSection collapsed={collapsed} setCollapsed={() => {}} />,
    as,
    apis: [dashboardsApi(api)],
  });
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

const pinCalls = (calls: RecordedRpcCall[]) =>
  calls
    .filter((c) => c.procedure.endsWith("HomePins") && c.procedure !== "getHomePins")
    .map((c) => [c.procedure, c.input]);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("PinnedDashboardsSection", () => {
  it("renders nothing for a guest and reads no pins", async () => {
    const view = await renderSection({ as: guestPersona() });
    await settle();
    expect(view.container.textContent).toBe("");
    expect(view.calls.map((call) => call.procedure)).not.toContain("getHomePins");
  });

  it("folds to its header while Home is red, and says nothing when nothing is pinned", async () => {
    const view = await renderSection({
      collapsed: true,
      pins: { source: "user", dashboards: [api, db], globalDashboards: [] },
      list: [api, db],
    });
    const toggle = await view.findByRole("button", { name: "Your dashboards" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(view.getByText("2 pinned")).toBeTruthy();
    expect(view.queryByRole("button", { name: /^Unpin/ })).toBeNull();
  });

  it("says nothing while Home is red when nothing is pinned", async () => {
    const empty = await renderSection({ collapsed: true, list: [api] });
    await settle();
    expect(empty.queryByRole("button", { name: "Your dashboards" })).toBeNull();
  });

  it("shows a failed pins read as an error, never as the empty invitation", async () => {
    const view = await renderSection({ failPins: true, list: [api] });
    expect(await view.findByText(/^Could not load your dashboards\./)).toBeTruthy();
    expect(view.queryByText("Add a dashboard to your home")).toBeNull();
    expect(view.queryByText("No dashboards yet")).toBeNull();
  });

  it("shows the quiet empty state by default and pins picked dashboards", async () => {
    const view = await renderSection({ list: [api, db] });
    expect(await view.findByText("Add a dashboard to your home")).toBeTruthy();
    expect(view.getByText("Your dashboards")).toBeTruthy();
    fireEvent.click(await view.findByRole("button", { name: "Add a dashboard" }));
    await pickDashboard("Database");
    await pickDashboard("API");
    fireEvent.click(view.getByRole("button", { name: "Pin 2 dashboards" }));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([
        ["setMyHomePins", { dashboardIds: ["b", "a"] }],
      ]),
    );
  });

  it("with no dashboard at all, points to Dashboards instead of Pin for everyone", async () => {
    // Regression (UX critic M2): a fresh install offered "Pin for everyone..."
    // and "Add a dashboard" with nothing to pin.
    const view = await renderSection({
      as: userPersona({ rules: [READ, HOME] }),
      list: [],
    });
    expect(await view.findByText("No dashboards yet")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Pin for everyone…" })).toBeNull();
    expect(view.queryByRole("button", { name: "Add a dashboard" })).toBeNull();
  });

  it("offers no empty state to a user who can open no dashboards", async () => {
    const view = await renderSection({ as: userPersona({ rules: [] }) });
    await settle();
    expect(view.container.textContent).toBe("");
  });

  it("renders each pin with Open, and reorders and unpins through setMyHomePins", async () => {
    const view = await renderSection({
      pins: { source: "user", dashboards: [api, db, edge], globalDashboards: [] },
    });
    // Each pin renders its grid inline, in order.
    await waitFor(() => expect(view.getAllByTestId(/^grid-/)).toHaveLength(3));
    expect(view.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual([
      "API",
      "Database",
      "Edge",
    ]);
    expect(view.getAllByRole("link", { name: /Open/ })[0]?.getAttribute("href")).toContain("/a");
    expect(view.getByRole("button", { name: "Move API up" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Move Edge up" }));
    await waitFor(() => expect(pinCalls(view.calls)).toHaveLength(1));
    fireEvent.click(view.getByRole("button", { name: "Unpin API" }));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([
        ["setMyHomePins", { dashboardIds: ["a", "c", "b"] }],
        ["setMyHomePins", { dashboardIds: ["b", "c"] }],
      ]),
    );
    expect(view.getByRole("button", { name: "Add another dashboard" })).toBeTruthy();
  });

  it("says quietly when the pins are the default for everyone; editing makes them the user's own", async () => {
    const view = await renderSection({
      pins: { source: "global", dashboards: [api, db], globalDashboards: [api, db] },
    });
    expect(await view.findByText("Pinned for everyone by your admins")).toBeTruthy();
    // Nothing of their own to reset yet, and no rule to edit the default.
    expect(view.queryByRole("button", { name: "Reset to the default" })).toBeNull();
    expect(view.queryByRole("button", { name: /Pin for everyone/ })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Unpin Database" }));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([["setMyHomePins", { dashboardIds: ["a"] }]]),
    );
  });

  it("lets a user with their own list reset to the default", async () => {
    const view = await renderSection({
      pins: { source: "user", dashboards: [], globalDashboards: [api] },
    });
    fireEvent.click(await view.findByRole("button", { name: "Reset to the default" }));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([["resetMyHomePins", {}]]),
    );
  });

  it("offers Pin for everyone only to holders of the home rule", async () => {
    const view = await renderSection({
      as: userPersona({ rules: [READ, HOME] }),
      pins: { source: "global", dashboards: [api], globalDashboards: [api] },
      list: [api, db],
    });
    fireEvent.click(await view.findByRole("button", { name: "Pin for everyone…" }));
    await waitFor(() => view.getByRole("button", { name: "Add dashboards" }));
    fireEvent.click(view.getByRole("button", { name: "Remove" }));
    fireEvent.click(view.getByRole("button", { name: "Add dashboards" }));
    await pickDashboard("Database");
    fireEvent.click(view.getByRole("button", { name: "Pin dashboard" }));
    await waitFor(() => view.getByRole("button", { name: "Save changes" }));
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([["setGlobalHomePins", { dashboardIds: ["b"] }]]),
    );
  });
});
