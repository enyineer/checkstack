import "@checkstack/test-utils-frontend/setup";
import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "bun:test";
import { Navigate, Route, Routes } from "react-router";
import {
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  IntegrationApi,
  integrationAccess,
  type ConnectionUsage,
  type IntegrationProviderInfo,
} from "@checkstack/integration-common";
import { ProviderConnectionsPage } from "./ProviderConnectionsPage";
import { IntegrationsLandingPage } from "./IntegrationsLandingPage";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const OPERATE = ruleId(integrationAccess.operate);
const MANAGE = ruleId(integrationAccess.manage);
const READ = ruleId(integrationAccess.read);

const jira: IntegrationProviderInfo = {
  qualifiedId: "jira",
  displayName: "Jira",
  ownerPluginId: "integration-jira",
  usedBy: "Automations",
  connectionSchema: { type: "object", properties: {} },
};

const prodJira = {
  id: "c1",
  providerId: "jira",
  name: "Prod Jira",
  configPreview: {},
  storedSecretFields: [],
  createdAt: new Date("2026-07-01T00:00:00Z"),
  updatedAt: new Date("2026-07-01T00:00:00Z"),
};

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const integration = (impl: Parameters<typeof mockApi<typeof IntegrationApi>>[1]) =>
  mockApi(IntegrationApi, impl);

const withConnections = () =>
  integration({
    listProviders: async () => [jira],
    listConnections: async () => [prodJira],
  });

/** The page reads `:providerId` from the route, so mount it under one. */
const connectionsPage = (
  <Routes>
    <Route path="/" element={<Navigate to="/integrations/jira" replace />} />
    <Route
      path="/integrations/:providerId"
      element={<ProviderConnectionsPage />}
    />
  </Routes>
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const integrationCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === IntegrationApi.pluginId).length;

describe("ProviderConnectionsPage: test (operate) vs edit and create (manage)", () => {
  it("gives a reader the list without any control", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ] }),
      apis: [withConnections()],
    });
    expect((await view.findAllByText("Prod Jira")).length).toBeGreaterThan(0);
    expect(view.queryAllByLabelText("Test Prod Jira")).toHaveLength(0);
    expect(view.queryAllByLabelText("Edit Prod Jira")).toHaveLength(0);
    expect(view.queryAllByLabelText("Delete Prod Jira")).toHaveLength(0);
    expect(view.queryByText("New connection")).toBeNull();
  });

  it("lets an operator test a connection but not edit, delete or create", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ, OPERATE] }),
      apis: [withConnections()],
    });
    expect((await view.findAllByLabelText("Test Prod Jira")).length).toBeGreaterThan(0);
    expect(view.queryAllByLabelText("Edit Prod Jira")).toHaveLength(0);
    expect(view.queryAllByLabelText("Delete Prod Jira")).toHaveLength(0);
    expect(view.queryByText("New connection")).toBeNull();
  });

  it("lets a manager test, edit, delete and create", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ, OPERATE, MANAGE] }),
      apis: [withConnections()],
    });
    expect((await view.findAllByLabelText("Edit Prod Jira")).length).toBeGreaterThan(0);
    fireEvent.click(view.getAllByLabelText("More actions for Prod Jira")[0]!);
    expect(await view.findByRole("menuitem", { name: "Test" })).toBeTruthy();
    expect(view.getByRole("menuitem", { name: "Delete" })).toBeTruthy();
    expect(view.queryAllByText("New connection").length).toBeGreaterThan(0);
  });
});

describe("ProviderConnectionsPage: single create action", () => {
  it("offers New connection once while no connection exists", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ, OPERATE, MANAGE] }),
      apis: [
        integration({
          listProviders: async () => [jira],
          listConnections: async () => [],
        }),
      ],
    });
    await view.findByText("No connections yet");
    expect(view.getAllByRole("button", { name: /New connection/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });
});

describe("ProviderConnectionsPage: no false empty state", () => {
  it("shows a failed connections read as an error, never as 'No connections yet'", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ] }),
      apis: [
        integration({
          listProviders: async () => [jira],
          listConnections: backendDown,
        }),
      ],
    });
    expect(await view.findByText("Could not load the connections.")).toBeTruthy();
    expect(view.queryByText("No connections yet")).toBeNull();
    expect(view.queryByText("Provider not found")).toBeNull();
  });

  it("shows a failed providers read as an error, never as 'Provider not found'", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ] }),
      apis: [
        integration({
          listProviders: backendDown,
          listConnections: async () => [],
        }),
      ],
    });
    expect(await view.findByText("Could not load the connections.")).toBeTruthy();
    expect(view.queryByText("Provider not found")).toBeNull();
  });

  it("calls nothing and claims nothing for a caller who may not read integrations", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [] }),
      apis: [withConnections()],
    });
    await settle();
    expect(view.queryByText("No connections yet")).toBeNull();
    expect(view.queryByText("Provider not found")).toBeNull();
    expect(integrationCalls(view.calls)).toBe(0);
  });
});

describe("IntegrationsLandingPage", () => {
  it("shows a failed read as an error, never as 'No integration providers'", async () => {
    const view = await renderPlugin({
      ui: <IntegrationsLandingPage />,
      as: userPersona({ rules: [READ] }),
      apis: [integration({ listProviders: backendDown })],
    });
    expect(
      await view.findByText("Could not load the integration providers."),
    ).toBeTruthy();
    expect(view.queryByText("No integration providers")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <IntegrationsLandingPage />,
      as: userPersona({ rules: [READ] }),
      apis: [integration({ listProviders: async () => [] })],
    });
    expect(await view.findByText("No integration providers")).toBeTruthy();
  });

  it("calls nothing and claims nothing for a caller who may not read integrations", async () => {
    const view = await renderPlugin({
      ui: <IntegrationsLandingPage />,
      as: userPersona({ rules: [] }),
      apis: [integration({ listProviders: async () => [] })],
    });
    await settle();
    expect(view.queryByText("No integration providers")).toBeNull();
    expect(integrationCalls(view.calls)).toBe(0);
  });
});

describe("ProviderConnectionsPage: an address of no provider (DEF-6)", () => {
  it("says so once the providers are known, without waiting for connections", async () => {
    let connectionReads = 0;
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ, OPERATE, MANAGE] }),
      apis: [
        integration({
          listProviders: async () => [{ ...jira, qualifiedId: "webex", displayName: "Webex" }],
          // The server refuses this read for an unknown provider.
          listConnections: () => {
            connectionReads += 1;
            return new Promise<never>(() => {});
          },
        }),
      ],
    });
    expect(await view.findByRole("heading", { name: "Provider not found", level: 1 })).toBeTruthy();
    expect(view.getByRole("link", { name: "Back to integrations" })).toBeTruthy();
    expect(view.queryByText("New connection")).toBeNull();
    expect(connectionReads).toBe(0);
  });
});

describe("ProviderConnectionsPage: deleting says what uses it (late/4)", () => {
  const openDelete = async (
    getConnectionUsage: () => Promise<ConnectionUsage>,
  ) => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ, OPERATE, MANAGE] }),
      apis: [
        integration({
          listProviders: async () => [jira],
          listConnections: async () => [prodJira],
          getConnectionUsage,
          deleteConnection: async () => ({ success: true }),
        }),
      ],
    });
    fireEvent.click((await view.findAllByLabelText("More actions for Prod Jira"))[0]!);
    fireEvent.click(await view.findByRole("menuitem", { name: "Delete" }));
    return { view, dialog: await view.findByRole("alertdialog").catch(() => view.findByRole("dialog")) };
  };

  it("names what the reader may see, counts the rest and deletes on confirm", async () => {
    const { view, dialog } = await openDelete(async () => ({
      uses: [{ kindLabel: "Automation", name: "Open a ticket" }],
      hiddenCount: 2,
      complete: true,
    }));
    expect(dialog.textContent).toContain("1 automation and 2 more things use it and stop working.");
    expect(dialog.textContent).toContain("Open a ticket (Automation)");
    expect(dialog.textContent).toContain("And 2 more that you do not have access to.");
    expect(view.calls.some((call) => call.procedure === "deleteConnection")).toBe(false);
    fireEvent.click(view.getByRole("button", { name: "Delete connection" }));
    await waitFor(() =>
      expect(view.calls.find((call) => call.procedure === "deleteConnection")?.input).toEqual({ id: "c1" }),
    );
  });

  it("does not speak of users when there are none", async () => {
    const { dialog } = await openDelete(async () => ({ uses: [], hiddenCount: 0, complete: true }));
    expect(dialog.textContent).toContain("credentials are deleted");
    expect(dialog.textContent).not.toMatch(/uses? it/);
  });

  it("says so when it could not be read what uses it", async () => {
    const { dialog } = await openDelete(backendDown);
    expect(dialog.textContent).toContain("could not find out what uses it");
  });
});

describe("ProviderConnectionsPage: the test result (DEF-49, DEF-53)", () => {
  it("says Not tested yet, then the reason of a failure on the row", async () => {
    const view = await renderPlugin({
      ui: connectionsPage,
      as: userPersona({ rules: [READ, OPERATE] }),
      apis: [
        integration({
          listProviders: async () => [jira],
          listConnections: async () => [prodJira],
          testConnection: async () => ({ ok: false, message: "The host name was not found." }),
        }),
      ],
    });
    expect((await view.findAllByText("Not tested yet")).length).toBeGreaterThan(0);
    fireEvent.click(view.getAllByLabelText("Test Prod Jira")[0]!);
    expect((await view.findAllByText("Not working")).length).toBeGreaterThan(0);
    expect(view.getAllByText(/The host name was not found/).length).toBeGreaterThan(0);
  });
});
