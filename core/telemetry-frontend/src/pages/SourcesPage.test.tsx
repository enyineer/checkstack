import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { Route, Routes, useLocation } from "react-router";
import { fireEvent } from "@testing-library/react";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { TelemetryApi, telemetryAccess } from "@checkstack/telemetry-common";
import { SourcesPage } from "./SourcesPage";

afterEach(() => cleanup());

const READ = `${telemetryAccess.read.pluginId}.${telemetryAccess.read.id}`;

describe("Settings > Telemetry sources: no false all-clear", () => {
  it("shows the error, not the onboarding empty state, when the list fails", async () => {
    const view = await renderPlugin({
      ui: <SourcesPage />,
      as: userPersona({ rules: [READ] }),
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => {
            throw new Error("backend down");
          },
          listSourceTypes: async () => ({ sourceTypes: [] }),
        }),
      ],
    });
    expect(await view.findByText("Could not load the sources.")).toBeTruthy();
    expect(view.queryByText("Send logs, metrics and traces to Checkstack")).toBeNull();
  });

  it("shows the onboarding empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <SourcesPage />,
      as: userPersona({ rules: [READ] }),
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => ({ sources: [] }),
          listSourceTypes: async () => ({ sourceTypes: [] }),
        }),
      ],
    });
    expect(await view.findByText("Send logs, metrics and traces to Checkstack")).toBeTruthy();
  });

  it("offers New source once while the list is empty", async () => {
    const view = await renderPlugin({
      ui: <SourcesPage />,
      as: adminPersona(),
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => ({ sources: [] }),
          listSourceTypes: async () => ({
            sourceTypes: [
              {
                id: "p.t",
                ownerPluginId: "p",
                displayName: "Type",
                description: "A type",
                signals: ["logs"],
                modes: ["push"],
                configSchema: {},
                supportsSatellite: false,
              },
            ],
          }),
        }),
      ],
    });
    await view.findByText("Send logs, metrics and traces to Checkstack");
    expect(view.getAllByRole("button", { name: /New source/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });

  it("words an empty team-filtered list as what the caller can see", async () => {
    const view = await renderPlugin({
      ui: <SourcesPage />,
      as: teamPersona({ manageableTypes: ["telemetry.source"] }),
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => ({ sources: [] }),
          listSourceTypes: async () => ({ sourceTypes: [] }),
        }),
      ],
    });
    expect(await view.findByText("No sources you can see")).toBeTruthy();
  });

  it("does not call the list for a caller without the read rule", async () => {
    const view = await renderPlugin({
      ui: <SourcesPage />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => ({ sources: [] }),
          listSourceTypes: async () => ({ sourceTypes: [] }),
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.calls.filter((call) => call.procedure === "listSources")).toEqual([]);
    expect(view.queryByText("Send logs, metrics and traces to Checkstack")).toBeNull();
  });
});

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

describe("Settings > Telemetry sources: the editor is a page", () => {
  const descriptor = {
    id: "demo.poller",
    ownerPluginId: "demo",
    displayName: "Poller",
    description: "",
    signals: ["metrics" as const],
    modes: ["pull" as const],
    configSchema: { type: "object", properties: {} },
    supportsSatellite: false,
    pull: { defaultIntervalSeconds: 60, minIntervalSeconds: 10 },
  };
  const source = {
    id: "src-1",
    sourceTypeId: "demo.poller",
    name: "Prod poller",
    description: null,
    config: {},
    storedSecretFields: [],
    bindings: [],
    bindingStreamNames: {},
    enabled: true,
    intervalSeconds: null,
    createdAt: new Date("2026-07-01T00:00:00Z"),
    updatedAt: new Date("2026-07-01T00:00:00Z"),
    lastRunAt: null,
    lastError: null,
    consecutiveFailures: 0,
    satelliteId: null,
  };
  const page = (
    <Routes>
      <Route path="/" element={<SourcesPage />} />
      <Route path="*" element={<WhereAmI />} />
    </Routes>
  );
  const apis = [
    mockApi(TelemetryApi, {
      listSources: async () => ({ sources: [source] }),
      listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
    }),
  ];

  it("opens the create page from New source", async () => {
    const view = await renderPlugin({ ui: page, apis });
    fireEvent.click(await view.findByRole("button", { name: /New source/ }));
    await waitFor(() =>
      expect(view.getByTestId("location").textContent).toBe("/settings/telemetry/source/new"),
    );
  });

  it("opens a source's edit page from its row", async () => {
    const view = await renderPlugin({ ui: page, apis });
    fireEvent.click(await view.findByRole("link", { name: "Edit Prod poller" }));
    await waitFor(() =>
      expect(view.getByTestId("location").textContent).toBe("/settings/telemetry/source/src-1"),
    );
  });

  const LONG = `connect ECONNREFUSED ${"10.0.0.1 ".repeat(40)}end of the error`;

  it("says Not working and shows the whole error on click (DEF-67)", async () => {
    const view = await renderPlugin({
      ui: page,
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => ({
            sources: [{ ...source, consecutiveFailures: 3, lastError: LONG }],
          }),
          listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
        }),
      ],
    });
    const badge = await view.findByRole("button", {
      name: "Not working: show the error of Prod poller",
    });
    expect(view.queryByText(LONG)).toBeNull();
    fireEvent.click(badge);
    expect(await view.findByText(LONG)).toBeTruthy();
    expect(view.getByText("3 tries failed in a row")).toBeTruthy();
  });

  it("replaces a token from the menu: asks first, then shows it once", async () => {
    const push = {
      ...descriptor,
      modes: ["push" as const],
      pull: undefined,
      push: { endpoints: [{ kind: "native" as const, path: "/api/x", label: "JSON" }] },
    };
    const view = await renderPlugin({
      ui: page,
      apis: [
        mockApi(TelemetryApi, {
          listSources: async () => ({ sources: [source] }),
          listSourceTypes: async () => ({ sourceTypes: [push] }),
          rotatePushToken: async () => ({ token: "tok_new", endpoints: push.push.endpoints }),
        }),
      ],
    });
    fireEvent.click(await view.findByRole("button", { name: /More actions/ }));
    fireEvent.click(await view.findByRole("menuitem", { name: "Replace token" }));
    expect(await view.findByText("Replace the token of Prod poller?")).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "rotatePushToken")).toBe(false);
    fireEvent.click(view.getByRole("button", { name: "Replace token" }));
    expect(await view.findByText("Copy your source token now")).toBeTruthy();
    expect(view.getByText("tok_new")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "I have saved it" }));
    await waitFor(() => expect(view.queryByText("tok_new")).toBeNull());
  });
});
