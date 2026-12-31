import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AnomalyApi, type AnomalyDto } from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { CatalogApi, type System } from "@checkstack/catalog-common";
import { plugin } from "./plugin";
import { AnomalyLandingStat } from "./components/AnomalyLandingStat";
import { AnomalyFieldMuteList } from "./components/AnomalyFieldMuteList";

/**
 * No false all-clear: a failed anomaly read is shown as an error, never as
 * "No open anomalies" / "No anomalies yet", and a caller who may not read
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
    expect(await view.findByText(/^Could not load the anomalies\./)).toBeTruthy();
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
        mockApi(HealthCheckApi, { getSystemAssociations: async () => [] }),
      ],
    });
    expect(await view.findByText(/^Could not load the anomalies\./)).toBeTruthy();
  });

  it("says what is unusual in words, with visible buttons outside the link", async () => {
    const anomaly = {
      id: "an-1",
      systemId: "sys-1",
      configurationId: "check-1",
      environmentId: null,
      fieldPath: "latencyMs",
      kind: "spike",
      state: "anomaly",
      direction: "above",
      observedValue: "720",
      baselineValue: 300.2,
      deviation: 2.9,
      startedAt: "2026-01-01T00:00:00.000Z",
      confirmedAt: "2026-01-01T00:05:00.000Z",
      recoveredAt: null,
      suppressedAt: null,
    } as unknown as AnomalyDto;
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.system-tab.anomalies",
      extensionProps: { system },
      apis: [
        mockApi(AnomalyApi, {
          getAnomalies: async ({ state }) => (state === "anomaly" ? [anomaly] : []),
          listAnomalyNotificationMutes: async () => [],
        }),
        mockApi(CatalogApi, { listSystemEnvironments: async () => [] }),
        mockApi(HealthCheckApi, { getSystemAssociations: async () => [] }),
      ],
    });
    expect(await view.findByText("Response time")).toBeTruthy();
    expect(view.getByText("720 ms, usually about 300 ms")).toBeTruthy();
    const text = view.container.textContent ?? "";
    expect(text).toContain("Confirmed");
    expect(text).not.toMatch(/latencyMs|σ|baseline|suppress/i);
    const ignore = view.getByRole("button", { name: "Ignore" });
    expect(ignore.closest("a")).toBeNull();
    expect(ignore.className).not.toContain("opacity-0");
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
        mockApi(HealthCheckApi, { getSystemAssociations: async () => [] }),
      ],
    });
    await settle();
    expect(view.queryByText("Mute all")).toBeNull();
    expect(anomalyCalls({ calls: view.calls, procedure: "getAnomalies" })).toBe(0);
  });
});

describe("a mute made while the check had one item of its type", () => {
  const SHARED = "collectors.http.request.latencyMs";
  const ITEM = "collectors.http.request#item-2.latencyMs";
  const anomaly = {
    id: "an-1",
    systemId: "sys-1",
    configurationId: "check-1",
    environmentId: null,
    fieldPath: ITEM,
    kind: "spike",
    state: "anomaly",
    direction: "above",
    observedValue: "720",
    baselineValue: 300,
    deviation: 2.9,
    startedAt: "2026-01-01T00:00:00.000Z",
    confirmedAt: "2026-01-01T00:05:00.000Z",
    recoveredAt: null,
    suppressedAt: null,
  } as unknown as AnomalyDto;

  const setup = () => {
    const mutes = new Set([SHARED]);
    const anomalyApi = mockApi(AnomalyApi, {
      getAnomalies: async ({ state }) =>
        state === undefined || state === "anomaly" ? [anomaly] : [],
      listAnomalyNotificationMutes: async () =>
        [...mutes].map((fieldPath) => ({
          systemId: "sys-1",
          fieldPath,
          mutedAt: "2026-01-01T00:00:00.000Z",
        })),
      unmuteAnomalyNotification: async ({ fieldPath = "" }) => {
        mutes.delete(fieldPath);
        return { success: true };
      },
      muteAnomalyNotification: async ({ fieldPath = "" }) => {
        mutes.add(fieldPath);
        return { success: true };
      },
    });
    return { mutes, anomalyApi };
  };

  it("shows on the item in the anomalies tab, and can be removed there", async () => {
    const { mutes, anomalyApi } = setup();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.system-tab.anomalies",
      extensionProps: { system },
      apis: [
        anomalyApi,
        mockApi(CatalogApi, { listSystemEnvironments: async () => [] }),
        mockApi(HealthCheckApi, { getSystemAssociations: async () => [] }),
      ],
    });
    fireEvent.click(await view.findByRole("button", { name: "Unmute" }));
    expect(await view.findByRole("button", { name: "Mute" })).toBeTruthy();
    expect([...mutes]).toEqual([]);
  });

  it("shows once in the Follow menu, and can be removed there", async () => {
    const { mutes, anomalyApi } = setup();
    const view = await renderPlugin({
      ui: <AnomalyFieldMuteList resourceKey="sys-1" />,
      apis: [anomalyApi],
    });
    await view.findByRole("button", { name: /^Unmute / });
    expect(view.getAllByRole("button", { name: /^(Unmute|Mute) (?!system)/ })).toHaveLength(1);
    fireEvent.click(view.getByRole("button", { name: /^Unmute / }));
    expect(await view.findByRole("button", { name: /^Mute (?!system)/ })).toBeTruthy();
    expect([...mutes]).toEqual([]);
  });
});

describe("Follow menu anomaly field list", () => {
  it("shows a failed anomaly read as an error, never 'No anomalies yet'", async () => {
    const view = await renderPlugin({
      ui: <AnomalyFieldMuteList resourceKey="sys-1" />,
      apis: [
        mockApi(AnomalyApi, {
          getAnomalies: backendDown,
          listAnomalyNotificationMutes: async () => [],
        }),
      ],
    });
    expect(await view.findByText(/^Could not load the anomalies\./)).toBeTruthy();
    expect(view.queryByText(/No anomalies yet/)).toBeNull();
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
    expect(await view.findByText(/No anomalies yet/)).toBeTruthy();
  });
});
