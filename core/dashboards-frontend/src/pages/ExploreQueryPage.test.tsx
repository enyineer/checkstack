import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { act, fireEvent } from "@testing-library/react";
import { useSearchParams } from "react-router";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { CatalogApi, type System } from "@checkstack/catalog-common";
import { DashboardDataSourceSlot, DashboardsApi } from "@checkstack/dashboards-common";
import { testPluginMetadata } from "@checkstack/common";
import {
  createFrontendPlugin,
  extensionScope,
  GlobalScopeContext,
  type GlobalScopeController,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { ExploreQueryPage } from "./ExploreQueryPage";

const metadata = testPluginMetadata({ pluginId: "explore-test" });

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const shell = {
  scope: {
    resolved: { start: new Date("2026-01-01T00:00:00Z"), end: new Date("2026-01-02T00:00:00Z") },
  },
  setPageDefaults: () => {},
  reportDefaultEnvironment: () => {},
} as unknown as GlobalScopeController;

beforeAll(() => {
  hostPluginRegistry.register(createFrontendPlugin({
    metadata,
    extensions: [
      extensionScope({ plugin: metadata }).slot(DashboardDataSourceSlot, {
        id: "source",
        metadata: {
          id: "explore-test.source",
          label: "Test source",
          description: "",
          produces: ["timeseries"],
          defaultQuery: () => ({ metric: "" }),
          normalizeQuery: (query) => ({ metric: "", ...query }),
          describeQuery: () => "",
          useQueryData: () => ({ status: "ready", frames: [] }) as never,
        },
        component: ({ query, onChange }) => (
          <button onClick={() => onChange({ ...query, metric: "latency" })}>
            {`Metric: ${String(query.metric)}`}
          </button>
        ),
      }),
    ],
  }));
});
afterAll(() => hostPluginRegistry.reset());
afterEach(() => cleanup());

/** What the top bar does: it keeps its choices in the URL of the page. */
function TopBar() {
  const [, setParams] = useSearchParams();
  const set = (key: string, value: string) => () =>
    setParams((current) => {
      current.set(key, value);
      return current;
    });
  return (
    <>
      <button onClick={set("range", "7d")}>7 days</button>
      <button onClick={() => setParams({ ds: "explore-test.source", system: system.id })}>Other link</button>
    </>
  );
}

describe("ExploreQueryPage", () => {
  it("keeps the edited query when the time range changes, and takes a new link's", async () => {
    const view = await renderPlugin({
      ui: (
        <GlobalScopeContext.Provider value={shell}>
          <TopBar />
          <ExploreQueryPage />
        </GlobalScopeContext.Provider>
      ),
      apis: [
        mockApi(DashboardsApi, {}),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [system] }) }),
      ],
    });
    const click = (text: string) => act(async () => fireEvent.click(view.getByText(text)));
    fireEvent.click(await view.findByText("Metric:"));
    expect(await view.findByText("Metric: latency")).toBeTruthy();
    await click("7 days");
    expect(view.getByText("Metric: latency")).toBeTruthy();
    await click("Other link");
    expect(await view.findByText("Metric:")).toBeTruthy();
  });
});
