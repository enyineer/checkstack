import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act } from "react";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { ApiDocsApi, type ApiOverview, type EndpointSummary } from "@checkstack/api-docs-common";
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
const ERROR_TEXT = "Could not load the API reference.";

const endpoint: EndpointSummary = {
  id: "catalog.updateSystemContacts",
  plugin: "catalog",
  pluginTitle: "Catalog",
  procedure: "updateSystemContacts",
  version: 1,
  method: "POST",
  path: "/rest/catalog/v1/updateSystemContacts",
  summary: "Change the contacts of a system",
  effect: "mutate",
  userType: "authenticated",
  externallyAccessible: true,
  accessRules: [],
  gate: { kind: "none" },
};

const overview: ApiOverview = {
  title: "API",
  baseUrl: "https://checkstack.example.com",
  restBase: "https://checkstack.example.com/rest",
  openApiUrl: "https://checkstack.example.com/rest/openapi.json",
  authentication: { scheme: "Bearer", header: "Authorization", createKeyAt: "/settings/access" },
  sections: [],
  errorCodes: [],
  plugins: [],
  totals: { endpoints: 1, external: 1, deprecated: 0 },
};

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

  it("marks the loaded reference as an identifier area (procedure names are its content)", async () => {
    const view = await renderPlugin({
      ui: <ApiDocsPage />,
      search: "view=endpoints",
      apis: [
        mockApi(ApiDocsApi, {
          getOverview: async () => ({
            title: "API",
            baseUrl: "http://localhost",
            restBase: "/rest",
            openApiUrl: "/api/openapi.json",
            authentication: { scheme: "Bearer", header: "Authorization", createKeyAt: "/settings" },
            sections: [],
            errorCodes: [],
            plugins: [],
            totals: { endpoints: 0, external: 0, deprecated: 0 },
          }),
          searchEndpoints: async () => ({ endpoints: [], total: 0 }),
        }),
      ],
    });
    expect(await view.findByLabelText("Search endpoints")).toBeTruthy();
    expect(view.container.querySelector("[data-id-display]")).not.toBeNull();
  });

  it("gives the name of a call its own line on a phone, never cut to a letter", async () => {
    const view = await renderPlugin({
      ui: <ApiDocsPage />,
      search: "view=endpoints",
      apis: [
        mockApi(ApiDocsApi, {
          getOverview: async () => overview,
          searchEndpoints: async () => ({ endpoints: [endpoint], total: 1 }),
        }),
      ],
    });
    const group = await view.findByRole("button", { name: /Catalog/ });
    act(() => group.click());
    const name = await view.findByText("updateSystemContacts");
    const classes = name.className.split(" ");
    // Below `sm` the button takes the whole first line and the badges wrap under it.
    expect(classes).not.toContain("truncate");
    expect(classes).toContain("sm:truncate");
    const row = name.closest("button");
    expect(row?.className.split(" ")).toContain("basis-full");
    expect(row?.parentElement?.className.split(" ")).toContain("flex-wrap");
  });
});
