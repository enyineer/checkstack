import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  TestGlobalScope,
  userPersona,
  type Persona,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import type { System } from "@checkstack/catalog-common";
import { tracestreamAccess } from "@checkstack/tracestream-common";
import { TracestreamApi } from "./api";
import tracestreamPlugin from "./index";
import { TraceStreamListPage } from "./pages/TraceStreamListPage";
import { TraceSystemLinksCard } from "./components/TraceSystemLinksCard";
import { ServicesTab } from "./components/tabs/ServicesTab";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const reader = () => userPersona({ rules: [tracestreamAccess.read.qualifiedId] });
const nobody = () => userPersona({ rules: [] });

const down = async (): Promise<never> => {
  throw new Error("backend down");
};

const failing = () =>
  mockApi(TracestreamApi, {
    listStreams: down,
    listStreamSummaries: down,
    listStreamsForSystem: down,
    listServices: down,
  });

const empty = () =>
  mockApi(TracestreamApi, {
    listStreams: async () => ({ streams: [] }),
    listStreamSummaries: async () => ({ summaries: [] }),
    listStreamsForSystem: async () => ({ streams: [] }),
    listServices: async () => ({ services: [] }),
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const traceCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === TracestreamApi.pluginId).length;

describe("Trace streams list page", () => {
  it("shows a failed read as an error, never as the empty onboarding state", async () => {
    const view = await renderPlugin({
      ui: <TraceStreamListPage />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the trace streams.")).toBeTruthy();
    expect(view.queryByText("No trace streams yet")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <TraceStreamListPage />,
      as: reader(),
      apis: [empty()],
    });
    expect(await view.findByText("No trace streams yet")).toBeTruthy();
  });

  it("never calls the list or shows the empty state for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <TraceStreamListPage />,
      as: nobody(),
      apis: [empty()],
    });
    await settle();
    expect(view.queryByText("No trace streams yet")).toBeNull();
    expect(traceCalls(view.calls)).toBe(0);
  });
});

describe("Stream services tab", () => {
  it("shows a failed read as an error, never as 'No services yet'", async () => {
    const view = await renderPlugin({
      ui: (
        <TestGlobalScope>
          <ServicesTab streamId="stream-1" />
        </TestGlobalScope>
      ),
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the services.")).toBeTruthy();
    expect(view.queryByText("No services yet")).toBeNull();
  });
});

describe("System hub traces card", () => {
  const renderCard = ({ as, apis }: { as: Persona; apis: ReturnType<typeof empty>[] }) =>
    renderPlugin({
      ui: (
        <TraceSystemLinksCard
          system={system}
          situation={undefined}
          environmentId={null}
          canManageSystem={false}
          subPath={null}
        />
      ),
      as,
      apis,
    });

  it("shows a failed read as an error, not as an absent card", async () => {
    const view = await renderCard({ as: reader(), apis: [failing()] });
    expect(await view.findByText("Could not load the linked trace streams.")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderCard({ as: nobody(), apis: [empty()] });
    await settle();
    expect(view.queryByText("Traces")).toBeNull();
    expect(traceCalls(view.calls)).toBe(0);
  });

  it("is not mounted by the hub for a caller who may not read trace streams", () => {
    const extensions = (tracestreamPlugin.extensions ?? []).filter((extension) =>
      extension.id.endsWith("system-tab-section.traces"),
    );
    expect(extensions).toHaveLength(1);
    const visible = (persona: Persona) =>
      filterReadableExtensions({ extensions, principal: persona.principal }).length;
    expect(visible(nobody())).toBe(0);
    expect(visible(reader())).toBe(1);
  });
});
