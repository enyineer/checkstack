import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  GlobalScopeContext,
  staticRead,
  type GlobalScopeController,
} from "@checkstack/frontend-api";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import { MetricsBrowser } from "./components/MetricsBrowser";
import { MetricStreamsLandingStat } from "./components/signals/MetricStreamsLandingStat";
import { streamPlaceholder } from "./dashboards/MetricQueryEditor";

/**
 * No false all-clear: a failed metric read is shown as an error, never as
 * "No metrics yet", and a caller who may not read streams gets no call. The
 * catalog-dependent surfaces (system hub card, list page) are covered in
 * `metricstream-catalog-reads.test.tsx`.
 */

afterEach(() => cleanup());

const noop = () => {};
const at = new Date("2026-12-08T12:00:00Z");
const scopeController: GlobalScopeController = {
  scope: {
    environmentId: undefined,
    defaultEnvironmentId: undefined,
    timeRange: { from: "now-24h", to: "now" },
    resolved: { start: at, end: at },
    refreshSeconds: 0,
    now: at,
    paused: undefined,
    explicit: { environment: false, timeRange: false, refresh: false },
    setEnvironment: noop,
    setTimeRange: noop,
    setRefresh: noop,
    pause: noop,
    resume: noop,
    refresh: noop,
  },
  setPageDefaults: noop,
  reportDefaultEnvironment: noop,
};

/** The landing stat as the shell mounts it (inside the global scope). */
const landingStat = (
  <GlobalScopeContext.Provider value={scopeController}>
    <MetricStreamsLandingStat />
  </GlobalScopeContext.Provider>
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const metricstreamCalls = ({
  calls,
  procedure,
}: {
  calls: { pluginId: string; procedure: string }[];
  procedure: string;
}) =>
  calls.filter(
    (call) =>
      call.pluginId === MetricstreamApi.pluginId && call.procedure === procedure,
  ).length;

describe("Metrics browser", () => {
  it("shows a failed metric-names read as an error, never 'No metrics yet'", async () => {
    const view = await renderPlugin({
      ui: <MetricsBrowser streamId="stream-1" />,
      apis: [mockApi(MetricstreamApi, { listMetricNames: backendDown })],
    });
    expect(await view.findByText("Could not load the metrics.")).toBeTruthy();
    expect(view.queryByText("No metrics yet")).toBeNull();
  });
});

describe("Signals landing stat", () => {
  it("says a failed count could not be loaded", async () => {
    const view = await renderPlugin({
      ui: landingStat,
      apis: [mockApi(MetricstreamApi, { listStreams: backendDown })],
    });
    expect(
      await view.findByText("Metric streams could not be loaded."),
    ).toBeTruthy();
  });

  it("never calls for a caller without the stream rule", async () => {
    const view = await renderPlugin({
      ui: landingStat,
      as: userPersona({ rules: [] }),
      apis: [mockApi(MetricstreamApi, { listStreams: async () => ({ streams: [] }) })],
    });
    await settle();
    expect(metricstreamCalls({ calls: view.calls, procedure: "listStreams" })).toBe(0);
    expect(view.queryByText(/metric streams?$/)).toBeNull();
  });
});

describe("streamPlaceholder", () => {
  it("never words a failed or denied read as 'no streams linked'", () => {
    expect(
      streamPlaceholder({
        read: staticRead({ state: "error", error: new Error("down") }),
        count: 0,
      }),
    ).toBe("Streams could not be loaded");
    expect(streamPlaceholder({ read: staticRead({ state: "denied" }), count: 0 })).toBe(
      "You cannot read this system's streams",
    );
    expect(streamPlaceholder({ read: staticRead({ state: "loading" }), count: 0 })).toBe(
      "Loading streams...",
    );
  });

  it("words an empty ready result by its scope", () => {
    expect(
      streamPlaceholder({ read: staticRead({ state: "ready", data: [] }), count: 0 }),
    ).toBe("No streams linked to this system");
    expect(
      streamPlaceholder({
        read: staticRead({ state: "ready", data: [], scope: "visible" }),
        count: 0,
      }),
    ).toBe("No linked streams you can see");
    expect(
      streamPlaceholder({ read: staticRead({ state: "ready", data: [] }), count: 2 }),
    ).toBe("Select a stream");
  });
});
