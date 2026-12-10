import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { integrationAccess } from "@checkstack/integration-common";

// Snapshot the real module before mocking so it can be restored.
const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
  useBreadcrumbLabel: () => {},
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { ProviderConnectionsPage } = await import("./ProviderConnectionsPage");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const OPERATE = ruleId(integrationAccess.operate);
const MANAGE = ruleId(integrationAccess.manage);
const READ = ruleId(integrationAccess.read);

function renderPage() {
  return render(
    <ToastProvider>
<ConfirmProvider>
      <MemoryRouter initialEntries={["/integrations/jira"]}>
        <Routes>
          <Route
            path="/integrations/:providerId"
            element={<ProviderConnectionsPage />}
          />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>
</ToastProvider>,
  );
}

describe("ProviderConnectionsPage: test (operate) vs edit and create (manage)", () => {
  beforeEach(() => {
    harness.reset();
    harness.setQueryData({
      "integration.listProviders": [
        {
          qualifiedId: "jira",
          displayName: "Jira",
          hasConnectionSchema: true,
          connectionSchema: { type: "object", properties: {} },
        },
      ],
      "integration.listConnections": [
        {
          id: "c1",
          providerId: "jira",
          name: "Prod Jira",
          configPreview: {},
          createdAt: new Date("2026-07-01T00:00:00Z"),
          updatedAt: new Date("2026-07-01T00:00:00Z"),
        },
      ],
    });
  });

  it("gives a reader the list without any control", () => {
    harness.hold([READ]);
    const { queryAllByLabelText, queryByText, queryAllByText } = renderPage();
    expect(queryAllByText("Prod Jira").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Test Prod Jira")).toHaveLength(0);
    expect(queryAllByLabelText("Edit Prod Jira")).toHaveLength(0);
    expect(queryAllByLabelText("Delete Prod Jira")).toHaveLength(0);
    expect(queryByText("New connection")).toBeNull();
  });

  it("lets an operator test a connection but not edit, delete or create", () => {
    harness.hold([OPERATE]);
    const { queryAllByLabelText, queryByText } = renderPage();
    expect(queryAllByLabelText("Test Prod Jira").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Edit Prod Jira")).toHaveLength(0);
    expect(queryAllByLabelText("Delete Prod Jira")).toHaveLength(0);
    expect(queryByText("New connection")).toBeNull();
  });

  it("lets a manager test, edit, delete and create", () => {
    harness.hold([MANAGE]);
    const { queryAllByLabelText, queryByText } = renderPage();
    expect(queryAllByLabelText("Test Prod Jira").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Edit Prod Jira").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Delete Prod Jira").length).toBeGreaterThan(0);
    expect(queryByText("New connection")).not.toBeNull();
  });
});
