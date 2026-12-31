import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
  type RecordedRpcCall,
} from "@checkstack/test-utils-frontend";
import { DashboardsApi, dashboardsAccess } from "@checkstack/dashboards-common";
import { HomePinMenu } from "./HomePinMenu";

afterEach(() => cleanup());

const READ = dashboardsAccess.dashboard.read.qualifiedId;
const HOME = dashboardsAccess.home.qualifiedId;

const summary = (id: string) => ({
  id,
  systemId: null,
  title: id,
  description: null,
  tags: [],
  visibility: "authenticated" as const,
  visibleRoleIds: [],
  panelCount: 0,
  createdBy: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

const dashboardsApi = ({
  dashboards,
  globalDashboards = [],
}: {
  dashboards: string[];
  globalDashboards?: string[];
}) =>
  mockApi(DashboardsApi, {
    getHomePins: async () => ({
      source: "user",
      dashboards: dashboards.map((id) => summary(id)),
      globalDashboards: globalDashboards.map((id) => summary(id)),
    }),
    setMyHomePins: async () => ({ success: true }),
    setGlobalHomePins: async () => ({ success: true }),
  });

const pinCalls = (calls: RecordedRpcCall[]) =>
  calls
    .filter((call) => call.procedure.endsWith("HomePins") && call.procedure !== "getHomePins")
    .map((call) => [call.procedure, call.input]);

describe("HomePinMenu", () => {
  it("renders nothing for a guest and reads no pins", async () => {
    const view = await renderPlugin({
      ui: <HomePinMenu dashboardId="d" />,
      as: guestPersona(),
      apis: [dashboardsApi({ dashboards: [] })],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.container.textContent).toBe("");
    expect(view.calls.map((call) => call.procedure)).not.toContain("getHomePins");
  });

  it("pins the dashboard after the existing pins", async () => {
    const view = await renderPlugin({
      ui: <HomePinMenu dashboardId="d" />,
      as: userPersona({ rules: [READ] }),
      apis: [dashboardsApi({ dashboards: ["a"] })],
    });
    fireEvent.click(await view.findByRole("button", { name: "Pin to home" }));
    // Without the home rule there is no "for everyone".
    expect(view.queryByText("For everyone")).toBeNull();
    fireEvent.click(view.getAllByText("Pin to home").at(-1)!);
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([
        ["setMyHomePins", { dashboardIds: ["a", "d"] }],
      ]),
    );
  });

  it("unpins a pinned dashboard", async () => {
    const view = await renderPlugin({
      ui: <HomePinMenu dashboardId="d" />,
      as: userPersona({ rules: [READ] }),
      apis: [dashboardsApi({ dashboards: ["d", "a"] })],
    });
    fireEvent.click(await view.findByRole("button", { name: "Pinned to home" }));
    fireEvent.click(await view.findByText("Unpin from home"));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([
        ["setMyHomePins", { dashboardIds: ["a"] }],
      ]),
    );
  });

  it("lets a holder of the home rule pin it for everyone", async () => {
    const view = await renderPlugin({
      ui: <HomePinMenu dashboardId="d" />,
      as: userPersona({ rules: [READ, HOME] }),
      apis: [dashboardsApi({ dashboards: [], globalDashboards: ["x"] })],
    });
    fireEvent.click(await view.findByRole("button", { name: "Pin to home" }));
    expect(await view.findByText("Only for me")).toBeTruthy();
    fireEvent.click(await view.findByText("For everyone"));
    await waitFor(() =>
      expect(pinCalls(view.calls)).toEqual([
        ["setGlobalHomePins", { dashboardIds: ["x", "d"] }],
      ]),
    );
  });
});
