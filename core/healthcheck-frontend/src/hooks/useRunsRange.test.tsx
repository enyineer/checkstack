import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { resolveTimeRange, type TimeRange } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  GlobalScopeContext,
  readScopeParams,
  type GlobalScopeDefaults,
} from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { SatelliteApi } from "@checkstack/satellite-common";
import {
  TestGlobalScope,
  act,
  cleanup,
  mockApi,
  render,
  renderHook,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { HealthCheckRunsPanel } from "../components/HealthCheckRunsPanel";
import { useAwaitsAnswer, useRunsRange } from "./useRunsRange";

/**
 * The run lists take their time range from the top bar, open on the last 7
 * days, and stay still while the clock of that range moves on.
 */

afterEach(cleanup);

const NOW = new Date("2026-12-16T12:00:00Z");
let extendTo: (args: { startDate: Date }) => void = () => {};

/** The part of the shell the hook needs: address, then page default, then 24 h. */
function Shell({ children }: { children: React.ReactNode }) {
  const { search } = useLocation();
  const [defaults, setDefaults] = useState<GlobalScopeDefaults>();
  const url = readScopeParams({ params: new URLSearchParams(search) });
  const timeRange: TimeRange =
    url.timeRange ?? defaults?.timeRange ?? { from: "now-24h", to: "now" };
  const { from: start, to: end } = resolveTimeRange({ range: timeRange, now: NOW });
  return (
    <TestGlobalScope
      scope={{
        timeRange,
        resolved: { start, end },
        now: NOW,
        explicit: { environment: false, timeRange: url.timeRange !== undefined, refresh: false },
      }}
    >
      <GlobalScopeContext.Consumer>
        {(controller) => (
          <GlobalScopeContext.Provider
            value={controller && { ...controller, setPageDefaults: setDefaults }}
          >
            {children}
          </GlobalScopeContext.Provider>
        )}
      </GlobalScopeContext.Consumer>
    </TestGlobalScope>
  );
}

function Page({ onChange }: { onChange: () => void }) {
  const range = useRunsRange({ onChange });
  extendTo = range.extendTo;
  return (
    <output>
      {range.startDate.toISOString()}|{useLocation().search}
    </output>
  );
}

const mount = (path: string) => {
  let changes = 0;
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Shell>
        <Page onChange={() => { changes++; }} />
      </Shell>
    </MemoryRouter>,
  );
  return { shown: () => view.getByRole("status").textContent, changes: () => changes };
};

describe("useRunsRange", () => {
  it("opens on the last 7 days without writing them into the address", () => {
    const page = mount("/runs?page=3");
    expect(page.shown()).toBe("2026-12-09T12:00:00.000Z|?page=3");
    // Back from a run returns to page 3: the default is not a change.
    expect(page.changes()).toBe(0);
  });

  it("follows a range in the address", () => {
    expect(mount("/runs?from=now-1h&to=now").shown()).toBe(
      "2026-12-16T11:00:00.000Z|?from=now-1h&to=now",
    );
  });

  it("extends the default for an older run, and leaves the address clean", async () => {
    const page = mount("/runs");
    await act(async () => extendTo({ startDate: new Date("2026-11-01T00:00:00Z") }));
    expect(page.shown()).toBe("2026-11-01T00:00:00.000Z|");
  });

  it("extends a chosen range in the address and reports the change", async () => {
    const page = mount("/runs?from=now-1h&to=now&status=failing");
    await act(async () => extendTo({ startDate: new Date("2026-11-01T00:00:00Z") }));
    expect(page.shown()).toStartWith("2026-11-01T00:00:00.000Z|?");
    expect(page.shown()).toContain("status=failing");
    expect(page.changes()).toBe(1);
  });
});

describe("useAwaitsAnswer", () => {
  type Args = Parameters<typeof useAwaitsAnswer>[0];
  const ready = (isPlaceholderData: boolean) => ({ state: "ready", isPlaceholderData });

  it("is false while only the clock moved, true for another page", () => {
    const hook = renderHook((args: Args) => useAwaitsAnswer(args), {
      initialProps: { read: { state: "loading" }, asked: "page 1" },
    });
    expect(hook.result.current).toBe(true);
    hook.rerender({ read: ready(false), asked: "page 1" });
    expect(hook.result.current).toBe(false);
    hook.rerender({ read: ready(true), asked: "page 1" });
    expect(hook.result.current).toBe(false);
    hook.rerender({ read: ready(true), asked: "page 2" });
    expect(hook.result.current).toBe(true);
    hook.rerender({ read: ready(false), asked: "page 2" });
    expect(hook.result.current).toBe(false);
  });
});

describe("the run list", () => {
  // The end is sent only for a range in the past: with one that ends "now" a run
  // that finished a moment later, or by a faster clock, would be missing.
  it.each([
    { to: "now", endDate: undefined },
    { to: "2026-12-16T12:00:00.000Z", endDate: NOW },
  ])("asks for the range to $to and the environment of the top bar and has no picker of its own", async ({ to, endDate }) => {
    const asked: Array<Record<string, unknown>> = [];
    const start = new Date("2026-12-16T06:00:00Z");
    const view = await renderPlugin({
      ui: (
        <TestGlobalScope
          scope={{ timeRange: { from: "now-6h", to }, resolved: { start, end: NOW }, environmentId: "env-1" }}
        >
          <HealthCheckRunsPanel />
        </TestGlobalScope>
      ),
      apis: [
        mockApi(HealthCheckApi, {
          getDetailedHistory: async (input) => {
            asked.push(input);
            return { runs: [], total: 0 };
          },
          getConfigurations: async () => ({ configurations: [] }),
        }),
        mockApi(CatalogApi, {
          listSystems: async () => ({ systems: [] }),
          listEnvironments: async () => [],
        }),
        mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) }),
      ],
    });
    await waitFor(() => expect(view.getByText("No runs in this time range")).toBeTruthy());
    expect(asked[0]).toMatchObject({ startDate: start, environmentId: "env-1" });
    expect(asked[0]!.endDate).toEqual(endDate);
    expect(view.queryByRole("combobox", { name: "Time range" })).toBeNull();
  });
});
