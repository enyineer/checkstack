import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { useSearchParams } from "react-router";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { SatelliteApi } from "@checkstack/satellite-common";
import {
  TestGlobalScope,
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import * as realSignalFrontend from "@checkstack/signal-frontend";

const realSignals = { ...realSignalFrontend };
mock.module("@checkstack/signal-frontend", () => ({
  ...realSignals,
  useSignal: () => {},
  useSubscribeAllSignals: () => {},
}));
afterAll(() => {
  mock.module("@checkstack/signal-frontend", () => realSignals);
});

const { HealthCheckDrawer } = await import("./HealthCheckDrawer");
const { HealthCheckRunsPanel } = await import("./HealthCheckRunsPanel");

/** Another filter is another list: it starts at its first page. */

afterEach(() => cleanup());

const run = (n: number) => ({
  id: `r${n}`,
  configurationId: "c1",
  systemId: "s1",
  status: "healthy" as const,
  result: {},
  timestamp: new Date("2026-01-01T00:00:00Z"),
});

const others = [
  mockApi(CatalogApi, {
    listSystems: async () => ({ systems: [] }),
    listEnvironments: async () => [],
  }),
  mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) }),
  mockApi(AnomalyApi, { getAnomalyBaselines: async () => [] }),
];

/** Offsets asked for, and an answer with `total` runs. */
function historyApi({ totalOf }: { totalOf: (input: { environmentId?: string | null; startDate?: unknown }) => number }) {
  const asked: number[] = [];
  const api = mockApi(HealthCheckApi, {
    getStrategies: async () => [],
    getConfigurations: async () => ({ configurations: [] }),
    getDetailedHistory: async (input) => {
      const { offset = 0, limit = 10 } = input;
      asked.push(offset);
      const total = totalOf(input);
      const count = Math.max(0, Math.min(limit, total - offset));
      return { runs: Array.from({ length: count }, (_, i) => run(offset + i)), total };
    },
  });
  return { api, asked };
}

describe("paging through runs", () => {
  it("starts at page 1 of another environment", async () => {
    const { api, asked } = historyApi({ totalOf: ({ environmentId }) => (environmentId ? 60 : 200) });
    function Page(): React.ReactElement {
      const [environmentId, setEnvironmentId] = React.useState<string>();
      const [params] = useSearchParams();
      return (
        <TestGlobalScope
          scope={{
            environmentId,
            explicit: { environment: environmentId !== undefined, timeRange: false, refresh: false },
          }}
        >
          <button onClick={() => setEnvironmentId("staging")}>staging</button>
          <output>{params.get("page") ?? "1"}</output>
          <HealthCheckRunsPanel />
        </TestGlobalScope>
      );
    }
    const view = await renderPlugin({ ui: <Page />, as: adminPersona(), apis: [api, ...others] });
    fireEvent.click(await view.findByRole("button", { name: "Next page" }));
    await waitFor(() => expect(asked.at(-1)).toBe(25));
    fireEvent.click(view.getByText("staging"));
    await waitFor(() => expect(asked.at(-1)).toBe(0));
    expect(view.getByRole("status").textContent).toBe("1");
  });

  it("keeps the runs of the drawer in sight when the time range changes", async () => {
    const day = 24 * 60 * 60 * 1000;
    const { api, asked } = historyApi({
      totalOf: ({ startDate }) => (startDate instanceof Date && Date.now() - startDate.getTime() > 2 * day ? 35 : 25),
    });
    const view = await renderPlugin({
      ui: (
        <HealthCheckDrawer
          open
          onOpenChange={() => {}}
          systemId="s1"
          item={{
            configurationId: "c1",
            strategyId: "http",
            name: "API",
            state: "healthy",
            intervalSeconds: 60,
            recentStatusHistory: [],
          }}
        />
      ),
      as: adminPersona(),
      apis: [api, ...others],
    });
    fireEvent.click(await view.findByRole("button", { name: "Next page" }));
    await waitFor(() => expect(asked.at(-1)).toBe(10));
    fireEvent.click(view.getByRole("button", { name: /Filters/ }));
    fireEvent.keyDown(await view.findByRole("combobox", { name: "Time range" }), { key: "ArrowDown" });
    fireEvent.click(await view.findByRole("option", { name: "Last 7 days" }));
    await waitFor(() => expect(asked.at(-1)).toBe(0));
    expect(view.getByText("Recent runs")).toBeTruthy();
  });
});
