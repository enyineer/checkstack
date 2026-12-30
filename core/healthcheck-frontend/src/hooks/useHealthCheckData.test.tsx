import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  adminPersona,
  cleanup,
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

const { useHealthCheckData } = await import("./useHealthCheckData");

afterEach(() => cleanup());

describe("useHealthCheckData", () => {
  it("asks for the runs without an environment when that is the slice", async () => {
    const asked: Array<string | null | undefined> = [];
    const api = mockApi(HealthCheckApi, {
      getDetailedAggregatedHistory: async ({ environmentId }) => {
        asked.push(environmentId);
        return { buckets: [], bucketIntervalSeconds: 60 };
      },
    });
    const dateRange = { startDate: new Date("2026-01-01"), endDate: new Date("2026-01-02") };
    function Page(): null {
      useHealthCheckData({
        systemId: "s1",
        configurationId: "c1",
        strategyId: "http",
        dateRange,
        environmentId: null,
      });
      return null;
    }
    await renderPlugin({ ui: <Page />, as: adminPersona(), apis: [api] });
    await waitFor(() => expect(asked).toEqual([null]));
  });
});
