import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import type { System } from "@checkstack/catalog-common";
import plugin from "./index";
import { MetricStreamListPage } from "./pages/MetricStreamListPage";

/**
 * No false all-clear on the catalog-embedded metric stream surfaces: a failed
 * read is shown as an error, never as the onboarding empty state or a
 * self-hidden card, and a caller who may not read streams gets no section and
 * no call.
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

describe("System hub metrics section", () => {
  it("shows a failed linked-streams read as an error instead of self-hiding", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "metricstream.system-tab-section.metrics",
      extensionProps: { system },
      apis: [mockApi(MetricstreamApi, { listStreamsForSystem: backendDown })],
    });
    expect(
      await view.findByText("Could not load the linked metric streams."),
    ).toBeTruthy();
  });

  it("is not mounted (and never calls) for a caller without the stream rule", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "metricstream.system-tab-section.metrics",
      extensionProps: { system },
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(MetricstreamApi, {
          listStreamsForSystem: async () => ({ streams: [] }),
        }),
      ],
    });
    await settle();
    expect(
      metricstreamCalls({ calls: view.calls, procedure: "listStreamsForSystem" }),
    ).toBe(0);
  });
});

describe("Metric streams list page", () => {
  it("shows a failed streams read as an error, never the onboarding empty state", async () => {
    const view = await renderPlugin({
      ui: <MetricStreamListPage />,
      apis: [
        mockApi(MetricstreamApi, {
          listStreams: backendDown,
          listStreamSummaries: async () => ({ summaries: [] }),
        }),
      ],
    });
    expect(await view.findByText("Could not load the streams.")).toBeTruthy();
    expect(view.queryByText("Turn your metrics into health")).toBeNull();
  });

  it("shows the onboarding empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <MetricStreamListPage />,
      apis: [
        mockApi(MetricstreamApi, {
          listStreams: async () => ({ streams: [] }),
          listStreamSummaries: async () => ({ summaries: [] }),
        }),
      ],
    });
    expect(await view.findByText("Turn your metrics into health")).toBeTruthy();
  });
});
