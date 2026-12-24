import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { automationAccess } from "@checkstack/automation-common";

// Snapshot the real module before mocking so it can be restored.
const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { AutomationEditPage } = await import("./AutomationEditPage");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const READ = ruleId(automationAccess.read);
const OPERATE = ruleId(automationAccess.operate);
const MANAGE = ruleId(automationAccess.manage);

function renderPage() {
  // The editor's shared target-name lookup reads React Query directly (the
  // app always provides a client).
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <ConfirmProvider>
      <MemoryRouter initialEntries={["/automations/a1/edit"]}>
        <Routes>
          <Route
            path="/automations/:automationId/edit"
            element={<AutomationEditPage />}
          />
        </Routes>
      </MemoryRouter>
      </ConfirmProvider>
    </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("AutomationEditPage: Run now (operate) vs Save (manage)", () => {
  beforeEach(() => {
    harness.reset();
    harness.setApi("auth.api", { useSession: () => ({ data: null }) });
  });

  it("hides Run now from a reader", async () => {
    harness.hold([READ]);
    const { queryByText } = renderPage();
    expect(queryByText("Run now")).toBeNull();
  });

  it("shows Run now to an operator who may not save", async () => {
    harness.hold([OPERATE]);
    const { queryByText } = renderPage();
    expect(queryByText("Run now")).not.toBeNull();
    expect(queryByText("Save changes")).toBeNull();
  });

  it("shows Run now to a manager", async () => {
    harness.hold([MANAGE]);
    const { queryByText } = renderPage();
    expect(queryByText("Run now")).not.toBeNull();
  });
});
