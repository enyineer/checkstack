import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { createApiRef } from "@checkstack/frontend-api";
import { SatelliteApi } from "@checkstack/satellite-common";
import { SatelliteListPage } from "./SatelliteListPage";

/**
 * No false all-clear: a failed satellite list is an error, never "No
 * satellites yet", and a caller who may not read satellites gets no list and
 * no call.
 */

afterEach(() => cleanup());

// The page's tip reads the session through the auth API (by ref id, so this
// package needs no dependency on auth-frontend). No session: no tip read.
const signedOutSession = provideApi(
  createApiRef<{ useSession: () => { data: null; isPending: boolean } }>({ plugin: { pluginId: "auth" }, id: "api" }),
  { useSession: () => ({ data: null, isPending: false }) },
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const listCalls = (calls: { pluginId: string; procedure: string }[]) =>
  calls.filter(
    (call) =>
      call.pluginId === SatelliteApi.pluginId &&
      call.procedure === "listSatellites",
  ).length;

describe("SatelliteListPage reads", () => {
  it("shows a failed list as an error, never 'No satellites yet'", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      apis: [mockApi(SatelliteApi, { listSatellites: backendDown })],
    });
    expect(await view.findByText("Could not load the satellites.")).toBeTruthy();
    expect(view.queryByText("Run checks from another network")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) })],
    });
    expect(await view.findByText("Run checks from another network")).toBeTruthy();
  });

  it("offers New satellite once while empty, in the empty state and not the header", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      as: adminPersona(),
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) })],
    });
    await view.findByText("Run checks from another network");
    expect(view.getAllByRole("button", { name: /New satellite/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });

  it("never lists or calls for a caller without the read rule", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      as: userPersona({ rules: [] }),
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) })],
    });
    await settle();
    expect(view.queryByText("Run checks from another network")).toBeNull();
    expect(listCalls(view.calls)).toBe(0);
  });
});
