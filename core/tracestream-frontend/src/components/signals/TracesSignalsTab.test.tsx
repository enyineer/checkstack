import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import {
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  TestGlobalScope,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  TracestreamApi,
  tracestreamAccess,
  type StreamTraceSummary,
} from "@checkstack/tracestream-common";
import { emptySignalsFilters } from "@checkstack/telemetry-common";
import { TracesSignalsTab } from "./TracesSignalsTab";

afterEach(() => cleanup());

const NOW = Date.parse("2026-12-16T12:00:00Z");
const trace = (id: number): StreamTraceSummary => ({
  streamId: "s1",
  traceId: `t${id}`,
  rootServiceName: "shop",
  rootSpanName: `order ${id}`,
  startTs: new Date(NOW + id * 1000),
  lastSpanAt: new Date(NOW + id * 1000),
  durationMs: 10,
  spanCount: 1,
  errorSpanCount: 0,
  hasError: false,
  retained: null,
});
const FILTERS = emptySignalsFilters();

/** The page with its auto refresh: every tick moves the end of the window. */
const Harness = () => {
  const [tick, setTick] = useState(0);
  return (
    <TestGlobalScope>
      <button type="button" onClick={() => setTick((n) => n + 1)}>
        refresh
      </button>
      <TracesSignalsTab
        kind="traces"
        filters={FILTERS}
        setFilters={() => {}}
        from={new Date(NOW - 86_400_000 + tick * 30_000).toISOString()}
        to={new Date(NOW + tick * 30_000).toISOString()}
        live
        refreshSeconds={30}
        reportFilterOptions={() => {}}
        setOpenAsQuery={() => {}}
        buildHref={() => "/"}
      />
    </TestGlobalScope>
  );
};

describe("TracesSignalsTab auto refresh", () => {
  it("keeps the loaded older traces", async () => {
    let newest = 10;
    const view = await renderPlugin({
      ui: <Harness />,
      as: userPersona({ rules: [tracestreamAccess.read.qualifiedId] }),
      apis: [
        mockApi(TracestreamApi, {
          searchTracesAcrossStreams: async ({ cursor }) => ({
            traces: cursor ? [trace(1)] : [trace(newest)],
            nextCursor: cursor
              ? null
              : {
                  startTs: trace(newest).startTs,
                  streamId: "s1",
                  traceId: `t${newest}`,
                },
            streams: [{ id: "s1", name: "Prod" }],
            deniedStreamIds: [],
            truncated: false,
          }),
          listServicesAcrossStreams: async () => ({
            services: [],
            streams: [],
            deniedStreamIds: [],
            truncated: false,
          }),
        }),
      ],
    });
    fireEvent.click(await view.findByRole("button", { name: "Load older" }));
    await view.findAllByText(/order 1$/);

    newest = 90;
    fireEvent.click(view.getByText("refresh"));
    const showNew = await view.findByRole("button", { name: "Show new traces" });
    expect(view.getAllByText(/order 10$/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/order 1$/).length).toBeGreaterThan(0);

    fireEvent.click(showNew);
    await waitFor(() =>
      expect(view.getAllByText(/order 90$/).length).toBeGreaterThan(0),
    );
    expect(view.queryAllByText(/order 1$/)).toEqual([]);
  });
});
