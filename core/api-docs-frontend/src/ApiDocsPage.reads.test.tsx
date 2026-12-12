import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { ApiDocsApi } from "@checkstack/api-docs-common";
import { ApiDocsPage } from "./ApiDocsPage";

/**
 * No false all-clear: a failed overview or endpoint list is an error, never
 * "No endpoint matches", and a caller without the docs rule makes no call.
 */

afterEach(() => cleanup());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const NO_MATCH = /No endpoint matches/;
const ERROR_TEXT = "Could not load the API reference";

describe("ApiDocsPage reads", () => {
  it("shows a failed endpoint list as an error, never 'No endpoint matches'", async () => {
    const view = await renderPlugin({
      ui: <ApiDocsPage />,
      search: "view=endpoints",
      apis: [mockApi(ApiDocsApi, { searchEndpoints: backendDown, getOverview: backendDown })],
    });
    expect(await view.findByText(ERROR_TEXT)).toBeTruthy();
    expect(view.queryByText(NO_MATCH)).toBeNull();
  });

  it("shows a failed overview as an error even when the endpoint list loads", async () => {
    const view = await renderPlugin({
      ui: <ApiDocsPage />,
      search: "view=endpoints",
      apis: [
        mockApi(ApiDocsApi, {
          getOverview: backendDown,
          searchEndpoints: async () => ({ endpoints: [], total: 0 }),
        }),
      ],
    });
    expect(await view.findByText(ERROR_TEXT)).toBeTruthy();
    expect(view.queryByText(NO_MATCH)).toBeNull();
  });

  it("makes no docs call for a caller without the read rule", async () => {
    const view = await renderPlugin({
      ui: <ApiDocsPage />,
      search: "view=endpoints",
      as: userPersona({ rules: [] }),
      apis: [mockApi(ApiDocsApi, { searchEndpoints: backendDown, getOverview: backendDown })],
    });
    await settle();
    expect(view.queryByText(NO_MATCH)).toBeNull();
    expect(view.calls.filter((call) => call.pluginId === ApiDocsApi.pluginId)).toEqual([]);
  });
});
