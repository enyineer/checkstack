import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { Navigate, Route, Routes } from "react-router";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import {
  IntegrationApi,
  integrationAccess,
  type IntegrationProviderInfo,
} from "@checkstack/integration-common";
import { ConnectionEditorPage } from "./ConnectionEditorPage";
import { ProviderConnectionsPage } from "./ProviderConnectionsPage";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;
const ALL = [integrationAccess.read, integrationAccess.operate, integrationAccess.manage].map(ruleId);

const jira: IntegrationProviderInfo = {
  qualifiedId: "jira",
  displayName: "Jira",
  ownerPluginId: "integration-jira",
  usedBy: "Automations",
  connectionSchema: {
    type: "object",
    properties: {
      baseUrl: { type: "string", title: "Base URL", minLength: 1 },
      apiToken: { type: "string", title: "API token", "x-secret": true },
    },
    required: ["baseUrl", "apiToken"],
  },
};

const prodJira = {
  id: "c1",
  providerId: "jira",
  name: "Prod Jira",
  configPreview: { baseUrl: "https://jira.example.com" },
  storedSecretFields: ["apiToken"],
  createdAt: new Date("2026-07-01T00:00:00Z"),
  updatedAt: new Date("2026-07-01T00:00:00Z"),
};

const pages = (start: string) => (
  <Routes>
    <Route path="/" element={<Navigate to={start} replace />} />
    <Route path="/settings/integrations/provider/:providerId" element={<ProviderConnectionsPage />} />
    <Route path="/settings/integrations/provider/:providerId/new" element={<ConnectionEditorPage />} />
    <Route path="/settings/integrations/provider/:providerId/:connectionId" element={<ConnectionEditorPage />} />
  </Routes>
);

function renderAt(start: string, getConnection: () => Promise<typeof prodJira> = async () => prodJira) {
  return renderPlugin({
    ui: pages(start),
    as: userPersona({ rules: ALL }),
    apis: [
      mockApi(IntegrationApi, {
        listProviders: async () => [jira],
        listConnections: async () => [prodJira],
        getConnection,
        createConnection: async () => ({ ...prodJira, id: "c2" }),
        updateConnection: async () => prodJira,
        testProviderConnection: async () => ({ ok: false, message: "401 Unauthorized" }),
        testConnection: async () => ({ ok: true, message: "Connected as bot" }),
      }),
    ],
  });
}

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const byId = (view: Awaited<ReturnType<typeof renderAt>>, id: string) => {
  const element = view.container.querySelector<HTMLInputElement>(`#${id}`);
  if (!element) throw new Error(`no element #${id}`);
  return element;
};

const callsOf = (view: Awaited<ReturnType<typeof renderAt>>, procedure: string) =>
  view.calls.filter((call) => call.procedure === procedure);

describe("ConnectionEditorPage: create", () => {
  it("opens from New connection on the list, with its sections", async () => {
    const view = await renderAt("/settings/integrations/provider/jira");
    fireEvent.click((await view.findAllByRole("button", { name: /New connection/ }))[0]!);
    expect(await view.findByText("New Jira connection")).toBeTruthy();
    for (const title of ["Connection", "Jira settings", "Test"]) {
      expect(view.getAllByText(title).length).toBeGreaterThan(0);
    }
  });

  it("lists the blockers and Save jumps instead of saving", async () => {
    const view = await renderAt("/settings/integrations/provider/jira/new");
    await view.findByText("New Jira connection");
    // Untouched: no blocker yet. Save lists them and creates nothing.
    expect(view.queryAllByText("Enter a connection name")).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "Create connection" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.getAllByText("Enter a connection name").length).toBeGreaterThan(0);
    expect(callsOf(view, "createConnection")).toHaveLength(0);
  });

  it("tests the draft without saving it and shows the reason of a failure", async () => {
    const view = await renderAt("/settings/integrations/provider/jira/new");
    await view.findByText("New Jira connection");
    typeInto(byId(view, "ic-field-baseUrl"), "https://jira.example.com");
    typeInto(byId(view, "ic-field-apiToken"), "secret");
    fireEvent.click(view.getByRole("button", { name: /Test connection/ }));
    expect((await view.findAllByText(/401 Unauthorized/)).length).toBeGreaterThan(0);
    expect(callsOf(view, "testProviderConnection")[0]?.input).toEqual({
      providerId: "jira",
      config: { baseUrl: "https://jira.example.com", apiToken: "secret" },
    });
    expect(callsOf(view, "createConnection")).toHaveLength(0);
  });

  it("creates the connection and returns to the provider's list", async () => {
    const view = await renderAt("/settings/integrations/provider/jira/new");
    await view.findByText("New Jira connection");
    typeInto(byId(view, "ic-name"), "Prod Jira");
    typeInto(byId(view, "ic-field-baseUrl"), "https://jira.example.com");
    typeInto(byId(view, "ic-field-apiToken"), "secret");
    await waitFor(() => expect(view.queryByText("Enter a connection name")).toBeNull());
    fireEvent.click(view.getByRole("button", { name: "Create connection" }));
    expect(await view.findByText("Jira connections")).toBeTruthy();
    expect(callsOf(view, "createConnection")[0]?.input).toEqual({
      providerId: "jira",
      name: "Prod Jira",
      config: { baseUrl: "https://jira.example.com", apiToken: "secret" },
    });
  });
});

describe("ConnectionEditorPage: edit", () => {
  it("answers a refused connection like a missing one", async () => {
    const view = await renderAt("/settings/integrations/provider/jira/c1", async () => {
      throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
    });
    expect(await view.findByText("Connection not found")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/Access denied|do not have access to the/);
  });

  it("opens from the row action, seeds the connection and keeps the stored secret on save", async () => {
    const view = await renderAt("/settings/integrations/provider/jira");
    fireEvent.click((await view.findAllByLabelText("Edit Prod Jira"))[0]!);
    await waitFor(() => expect(byId(view, "ic-name").value).toBe("Prod Jira"));
    typeInto(byId(view, "ic-name"), "Prod Jira EU");
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    expect(await view.findByText("Jira connections")).toBeTruthy();
    expect(callsOf(view, "updateConnection")[0]?.input).toEqual({
      id: "c1",
      updates: { name: "Prod Jira EU", config: { baseUrl: "https://jira.example.com" } },
    });
  });

  it("tests the saved connection while the stored secret is kept", async () => {
    const view = await renderAt("/settings/integrations/provider/jira/c1");
    await waitFor(() => expect(byId(view, "ic-name").value).toBe("Prod Jira"));
    fireEvent.click(view.getByRole("button", { name: /Test connection/ }));
    expect(await view.findByText("Connected as bot")).toBeTruthy();
    expect(callsOf(view, "testConnection")[0]?.input).toEqual({ id: "c1" });
  });
});
