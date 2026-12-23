import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { CatalogApi, type System } from "@checkstack/catalog-common";
import { plugin } from "./plugin";
import { AnomalyLandingStat } from "./components/AnomalyLandingStat";
import { AnomalyFieldMuteList } from "./components/AnomalyFieldMuteList";

/**
 * No false all-clear: a failed anomaly read is shown as an error, never as
 * "No open anomalies" / "No tracked fields yet", and a caller who may not read
 * the anomaly feed gets no section and no call.
 */

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const anomalyCalls = ({
  calls,
  procedure,
}: {
  calls: { pluginId: string; procedure: string }[];
  procedure: string;
}) =>
  calls.filter(
    (call) => call.pluginId === AnomalyApi.pluginId && call.procedure === procedure,
  ).length;

describe("Anomalies landing stat", () => {
  it("says a failed count could not be loaded, never 'No open anomalies'", async () => {
    const view = await renderPlugin({
      ui: <AnomalyLandingStat />,
      apis: [mockApi(AnomalyApi, { getAnomalyCounts: backendDown })],
    });
    expect(await view.findByText("Anomalies could not be loaded.")).toBeTruthy();
    expect(view.queryByText("No open anomalies")).toBeNull();
  });

  it("shows 'No open anomalies' for a ready zero count", async () => {
    const view = await renderPlugin({
      ui: <AnomalyLandingStat />,
      apis: [
        mockApi(AnomalyApi, {
          getAnomalyCounts: async () => ({ active: 0, suspicious: 0, suppressed: 0 }),
        }),
      ],
    });
    expect(await view.findByText("No open anomalies")).toBeTruthy();
  });

  it("renders nothing and never calls for a caller without the feed rule", async () => {
    const view = await renderPlugin({
      ui: <AnomalyLandingStat />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(AnomalyApi, {
          getAnomalyCounts: async () => ({ active: 0, suspicious: 0, suppressed: 0 }),
        }),
      ],
    });
    await settle();
    expect(view.queryByText("No open anomalies")).toBeNull();
    expect(anomalyCalls({ calls: view.calls, procedure: "getAnomalyCounts" })).toBe(0);
  });
});

describe("System hub anomalies tab body", () => {
  it("shows a failed anomaly read as an error instead of vanishing", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.system-tab.anomalies",
      extensionProps: { system },
      apis: [
        mockApi(AnomalyApi, {
          getAnomalies: backendDown,
          listAnomalyNotificationMutes: async () => [],
        }),
        mockApi(CatalogApi, { listSystemEnvironments: async () => [] }),
      ],
    });
    expect(await view.findByText("Could not load the anomalies.")).toBeTruthy();
  });

  it("is not mounted (and never calls) for a caller without the feed rule", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.system-tab.anomalies",
      extensionProps: { system },
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(AnomalyApi, {
          getAnomalies: async () => [],
          listAnomalyNotificationMutes: async () => [],
        }),
        mockApi(CatalogApi, { listSystemEnvironments: async () => [] }),
      ],
    });
    await settle();
    expect(view.queryByText("System anomalies")).toBeNull();
    expect(anomalyCalls({ calls: view.calls, procedure: "getAnomalies" })).toBe(0);
  });
});

describe("Follow menu anomaly field list", () => {
  it("shows a failed anomaly read as an error, never 'No tracked fields yet'", async () => {
    const view = await renderPlugin({
      ui: <AnomalyFieldMuteList resourceKey="sys-1" />,
      apis: [
        mockApi(AnomalyApi, {
          getAnomalies: backendDown,
          listAnomalyNotificationMutes: async () => [],
        }),
      ],
    });
    expect(await view.findByText("Could not load the anomaly fields.")).toBeTruthy();
    expect(view.queryByText(/No tracked fields yet/)).toBeNull();
  });

  it("shows the empty hint for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <AnomalyFieldMuteList resourceKey="sys-1" />,
      apis: [
        mockApi(AnomalyApi, {
          getAnomalies: async () => [],
          listAnomalyNotificationMutes: async () => [],
        }),
      ],
    });
    expect(await view.findByText(/No tracked fields yet/)).toBeTruthy();
  });
});
