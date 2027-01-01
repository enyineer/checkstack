import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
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
  LogstreamApi,
  logstreamAccess,
  type LogEvent,
} from "@checkstack/logstream-common";
import { emptySignalsFilters } from "@checkstack/telemetry-common";
import { LogsSignalsTab } from "./LogsSignalsTab";

afterEach(() => cleanup());

// happy-dom has no layout; the list needs a size to mount its rows.
const sizeProps = ["offsetHeight", "offsetWidth", "clientHeight", "clientWidth"] as const;
const originals = sizeProps.map((prop) =>
  Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop),
);
beforeAll(() => {
  for (const prop of sizeProps) {
    Object.defineProperty(HTMLElement.prototype, prop, {
      configurable: true,
      get: () => 600,
    });
  }
});
afterAll(() => {
  for (const [index, prop] of sizeProps.entries()) {
    const original = originals[index];
    if (original) Object.defineProperty(HTMLElement.prototype, prop, original);
  }
});

const NOW = Date.parse("2026-12-16T12:00:00Z");
const line = (id: number): LogEvent => ({
  id: String(id),
  streamId: "s1",
  ts: new Date(NOW + id * 1000),
  observedAt: new Date(NOW + id * 1000),
  severityNumber: 9,
  severityText: null,
  band: "info",
  body: `line ${id}`,
  attributes: { place: `place of ${id}` },
  resource: null,
  patternId: null,
  traceId: null,
  spanId: null,
});
const COVERED = {
  streams: [{ id: "s1", name: "Prod" }],
  deniedStreamIds: [],
  truncated: false,
};
const FILTERS = emptySignalsFilters();

/** The page with its auto refresh: every tick moves the end of the window. */
const Harness = () => {
  const [tick, setTick] = useState(0);
  return (
    <TestGlobalScope>
      <button type="button" onClick={() => setTick((n) => n + 1)}>
        refresh
      </button>
      <LogsSignalsTab
        kind="logs"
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

describe("LogsSignalsTab auto refresh", () => {
  it("keeps the loaded older lines and the open line", async () => {
    let newest = 10;
    const view = await renderPlugin({
      ui: <Harness />,
      as: userPersona({ rules: [logstreamAccess.read.qualifiedId] }),
      apis: [
        mockApi(LogstreamApi, {
          searchEventsAcrossStreams: async ({ cursor }) => ({
            events: cursor ? [line(1)] : [line(newest), line(newest - 1)],
            nextCursor: cursor
              ? null
              : { ts: line(newest - 1).ts, id: String(newest - 1) },
            ...COVERED,
          }),
          getSeverityBucketsAcrossStreams: async () => ({
            grain: "minute",
            points: [],
            ...COVERED,
          }),
          listPatternsAcrossStreams: async () => ({
            patterns: [],
            ...COVERED,
          }),
        }),
      ],
    });
    fireEvent.click(await view.findByRole("button", { name: "Load older" }));
    fireEvent.click(await view.findByText("line 1"));
    await view.findByText(/place of 1/);

    newest = 90;
    fireEvent.click(view.getByText("refresh"));
    const showNew = await view.findByRole("button", { name: "Show new lines" });
    expect(view.getByText("line 10")).toBeTruthy();
    expect(view.getAllByText("line 1").length).toBeGreaterThan(0);
    expect(view.getByText(/place of 1/)).toBeTruthy();
    expect(view.queryByText("line 90")).toBeNull();

    fireEvent.click(showNew);
    await waitFor(() => expect(view.getByText("line 90")).toBeTruthy());
    expect(view.queryByText("line 1")).toBeNull();
  });
});
