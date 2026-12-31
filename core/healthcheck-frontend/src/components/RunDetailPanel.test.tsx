import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi, runToResultEnvelope } from "@checkstack/healthcheck-common";
import {
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";

const { RunDetailPanel } = await import("./RunDetailPanel");

afterEach(() => cleanup());

const storedRun = (runId: string) => ({
  id: runId,
  configurationId: "c1",
  systemId: "s1",
  status: "healthy" as const,
  result: {},
  timestamp: new Date("2026-01-01T00:00:00Z"),
});

describe("RunDetailPanel", () => {
  it("shows the result of Run again only for the run it was made from", async () => {
    const api = mockApi(HealthCheckApi, {
      getRunById: async ({ runId }) => storedRun(runId),
      getRunCaptures: async () => null,
      getCollectors: async () => [],
      getConfiguration: async () => ({
        id: "c1",
        name: "API",
        strategyId: "http",
        config: {},
        intervalSeconds: 60,
        paused: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      testNow: async () =>
        runToResultEnvelope({
          run: {},
          at: "2026-01-02T00:00:00.000Z",
          location: { label: "Local" },
          collectors: [],
        }),
    });
    function Page(): React.ReactElement {
      const [runId, setRunId] = React.useState("r1");
      return (
        <>
          <button onClick={() => setRunId("r2")}>next run</button>
          <RunDetailPanel runId={runId} strategyId="http" />
        </>
      );
    }
    const view = await renderPlugin({
      ui: <Page />,
      as: adminPersona(),
      apis: [api, mockApi(CatalogApi, { listEnvironments: async () => [] })],
    });
    fireEvent.click(await view.findByRole("button", { name: /Run again/ }));
    await view.findByText("Run again result");
    fireEvent.click(view.getByText("next run"));
    await waitFor(() => expect(view.queryByText("Run again result")).toBeNull());
  });
});
