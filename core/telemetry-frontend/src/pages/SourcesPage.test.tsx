import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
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
    expect(await view.findByText("Could not load sources")).toBeTruthy();
    expect(view.queryByText("Ingest telemetry from anywhere")).toBeNull();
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
    expect(await view.findByText("Ingest telemetry from anywhere")).toBeTruthy();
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
    expect(view.queryByText("Ingest telemetry from anywhere")).toBeNull();
  });
});
