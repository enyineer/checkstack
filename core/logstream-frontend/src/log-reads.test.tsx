import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
  type Persona,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import type { System } from "@checkstack/catalog-common";
import { LogstreamApi, logstreamAccess } from "@checkstack/logstream-common";
import logstreamPlugin from "./index";
import { LogStreamListPage } from "./pages/LogStreamListPage";
import { LogsSystemCard } from "./components/LogsSystemCard";
import { PatternOccurrencesChart } from "./components/PatternOccurrencesChart";
import { CorrelatedLogs } from "./components/CorrelatedLogs";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const reader = () => userPersona({ rules: [logstreamAccess.read.qualifiedId] });
const nobody = () => userPersona({ rules: [] });

const down = async (): Promise<never> => {
  throw new Error("backend down");
};

const failing = () =>
  mockApi(LogstreamApi, {
    listStreams: down,
    listStreamSummaries: down,
    listStreamsForSystem: down,
    getPatternBuckets: down,
    findEventsByTraceId: down,
  });

const empty = () =>
  mockApi(LogstreamApi, {
    listStreams: async () => ({ streams: [] }),
    listStreamSummaries: async () => ({ summaries: [] }),
    listStreamsForSystem: async () => ({ streams: [] }),
    getPatternBuckets: async () => ({ grain: "hour" as const, points: [] }),
    findEventsByTraceId: async () => ({ matches: [] }),
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const logCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === LogstreamApi.pluginId).length;

const from = new Date("2026-01-01T00:00:00Z");
const to = new Date("2026-01-02T00:00:00Z");

describe("Log streams list page", () => {
  it("shows a failed read as an error, never as the empty onboarding state", async () => {
    const view = await renderPlugin({
      ui: <LogStreamListPage />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the streams.")).toBeTruthy();
    expect(view.queryByText(/Turn your logs into health/)).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <LogStreamListPage />,
      as: reader(),
      apis: [empty()],
    });
    expect(await view.findByText(/Turn your logs into health/)).toBeTruthy();
  });

  it("never calls the list or shows the empty state for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <LogStreamListPage />,
      as: nobody(),
      apis: [empty()],
    });
    await settle();
    expect(view.queryByText(/Turn your logs into health/)).toBeNull();
    expect(logCalls(view.calls)).toBe(0);
  });
});

describe("Pattern occurrences chart", () => {
  const renderChart = ({ as, apis }: { as: Persona; apis: ReturnType<typeof empty>[] }) =>
    renderPlugin({
      ui: (
        <PatternOccurrencesChart
          streamId="stream-1"
          patternId="pattern-1"
          from={from}
          to={to}
        />
      ),
      as,
      apis,
    });

  it("shows a failed read as an error, never as 'No occurrences'", async () => {
    const view = await renderChart({ as: reader(), apis: [failing()] });
    expect(await view.findByText("Could not load the pattern occurrences.")).toBeTruthy();
    expect(view.queryByText("No occurrences in this range")).toBeNull();
  });

  it("shows the empty state for a ready read without occurrences", async () => {
    const view = await renderChart({ as: reader(), apis: [empty()] });
    expect(await view.findByText("No occurrences in this range")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderChart({ as: nobody(), apis: [empty()] });
    await settle();
    expect(view.queryByText("Pattern occurrences")).toBeNull();
    expect(view.queryByText("No occurrences in this range")).toBeNull();
    expect(logCalls(view.calls)).toBe(0);
  });
});

describe("Correlated logs panel", () => {
  it("shows a failed read as an error, not as an absent panel", async () => {
    const view = await renderPlugin({
      ui: <CorrelatedLogs traceId="abc" startTs={from} endTs={to} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the correlated logs.")).toBeTruthy();
  });

  it("is not mounted by the trace view for a caller who may not read logs", () => {
    const extensions = (logstreamPlugin.extensions ?? []).filter((extension) =>
      extension.id.endsWith("trace-correlations"),
    );
    expect(extensions).toHaveLength(1);
    const visible = (persona: Persona) =>
      filterReadableExtensions({ extensions, principal: persona.principal }).length;
    expect(visible(nobody())).toBe(0);
    expect(visible(reader())).toBe(1);
  });
});

describe("System hub logs card", () => {
  const renderCard = ({ as, apis }: { as: Persona; apis: ReturnType<typeof empty>[] }) =>
    renderPlugin({
      ui: (
        <LogsSystemCard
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
    expect(await view.findByText("Could not load the linked log streams.")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderCard({ as: nobody(), apis: [empty()] });
    await settle();
    expect(view.queryByText("Logs")).toBeNull();
    expect(logCalls(view.calls)).toBe(0);
  });

  it("is not mounted by the hub for a caller who may not read log streams", () => {
    const extensions = (logstreamPlugin.extensions ?? []).filter((extension) =>
      extension.id.endsWith("system-tab-section.logs"),
    );
    expect(extensions).toHaveLength(1);
    const visible = (persona: Persona) =>
      filterReadableExtensions({ extensions, principal: persona.principal }).length;
    expect(visible(nobody())).toBe(0);
    expect(visible(reader())).toBe(1);
  });
});
