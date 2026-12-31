import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import {
  DEFAULT_FINDABILITY_SETTINGS,
  NavigationApi,
  type FindabilityReport,
} from "@checkstack/navigation-common";
import { FindabilitySettingsPage } from "./FindabilitySettingsPage";

/**
 * No false all-clear: a failed findability report is an error, never the
 * report's "No data yet" empty state.
 */

afterEach(() => cleanup());

const EMPTY_REPORT: FindabilityReport = {
  enabled: true,
  since: "2026-11-11",
  totals: {
    pageViews: 0,
    searchNavigations: 0,
    searchesAbandoned: 0,
    searchesWithoutResults: 0,
    deadEnds: 0,
  },
  deadEnds: [],
  slowestToReach: [],
  searchDestinations: [],
  searchesLedNowhere: [],
};

const getFindabilitySettings = async () => DEFAULT_FINDABILITY_SETTINGS;

describe("FindabilitySettingsPage reads", () => {
  it("shows a failed report as an error, never 'No data yet'", async () => {
    const view = await renderPlugin({
      ui: <FindabilitySettingsPage />,
      apis: [
        mockApi(NavigationApi, {
          getFindabilitySettings,
          getFindabilityReport: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load the report.")).toBeTruthy();
    expect(view.queryByText("No data yet")).toBeNull();
  });

  it("shows 'No data yet' for a ready empty report", async () => {
    const view = await renderPlugin({
      ui: <FindabilitySettingsPage />,
      apis: [
        mockApi(NavigationApi, {
          getFindabilitySettings,
          getFindabilityReport: async () => EMPTY_REPORT,
        }),
      ],
    });
    expect(await view.findByText("No data yet")).toBeTruthy();
    expect(view.queryByText("Could not load the report.")).toBeNull();
  });
});
