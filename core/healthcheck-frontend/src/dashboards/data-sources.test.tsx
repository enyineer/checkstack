import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { staticRead } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { TriageApi } from "@checkstack/triage-common";
import type { DataSourceQueryContext } from "@checkstack/dashboards-common";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import healthcheckPlugin from "../index";
import { keptPreviousRead } from "./useKeptPreviousRead";
import { useHealthStatusData } from "./useHealthStatusData";
import { useHealthMetricsData } from "./useHealthMetricsData";

/**
 * The health dashboard data sources return a gated read: a failed read is an
 * error (the panel shows it), a denied one is denied, never an empty frame
 * list (which a panel renders as "no data", a false all-clear).
 */

afterEach(() => cleanup());

const context: DataSourceQueryContext = {
  systemId: "sys-1",
  timeRange: {
    from: new Date("2026-01-01T00:00:00Z"),
    to: new Date("2026-01-01T01:00:00Z"),
  },
  maxDataPoints: 100,
};

function StatusProbe() {
  const read = useHealthStatusData({
    query: { includeSystemRow: false },
    context,
    enabled: true,
  });
  return <p>status:{read.state}</p>;
}

function MetricsProbe() {
  const read = useHealthMetricsData({
    query: { configurationId: "", metric: "latencyAvg" },
    context,
    enabled: true,
  });
  return <p>metrics:{read.state}</p>;
}

const fail = async (): Promise<never> => {
  throw new Error("backend down");
};

describe("health dashboard data sources", () => {
  it("the status source is an error when its read fails", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: <StatusProbe />,
      apis: [
        mockApi(HealthCheckApi, { getSystemHealthStatus: fail }),
        mockApi(TriageApi, {}),
      ],
    });
    await view.findByText("status:error");
  });

  it("the status source is denied (and never calls) without status read", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      as: userPersona(),
      ui: <StatusProbe />,
      apis: [
        mockApi(HealthCheckApi, { getSystemHealthStatus: fail }),
        mockApi(TriageApi, {}),
      ],
    });
    await view.findByText("status:denied");
    expect(view.calls.map((call) => call.procedure)).not.toContain("getSystemHealthStatus");
  });

  it("the metrics source is an error when its check list read fails", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: <MetricsProbe />,
      apis: [
        mockApi(HealthCheckApi, {
          getSystemHealthOverview: fail,
          getAggregatedHistory: fail,
        }),
      ],
    });
    await view.findByText("metrics:error");
  });

  it("the metrics source is ready with an empty frame for a system without checks", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: <MetricsProbe />,
      apis: [
        mockApi(HealthCheckApi, {
          getSystemHealthOverview: async () => ({ systemId: "sys-1", checks: [] }),
          getAggregatedHistory: fail,
        }),
      ],
    });
    await view.findByText("metrics:ready");
  });
});

describe("keptPreviousRead", () => {
  const previous = staticRead({ state: "ready", data: [1] });
  const ready = previous.state === "ready" ? previous : undefined;

  it("keeps the previous ready data while a new key loads", () => {
    const shown = keptPreviousRead({ read: staticRead({ state: "loading" }), previous: ready });
    expect(shown.state).toBe("ready");
    expect(shown.state === "ready" && shown.isPlaceholderData).toBe(true);
  });

  it("never hides an error or a denial behind stale data", () => {
    const error = staticRead<number[]>({ state: "error", error: new Error("x") });
    expect(keptPreviousRead({ read: error, previous: ready }).state).toBe("error");
    const denied = staticRead<number[]>({ state: "denied" });
    expect(keptPreviousRead({ read: denied, previous: ready }).state).toBe("denied");
  });
});
