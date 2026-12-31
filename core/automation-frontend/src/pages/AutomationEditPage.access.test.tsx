import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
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

function renderPage({ url = "/automations/a1/edit" }: { url?: string } = {}) {
  // The editor's shared target-name lookup reads React Query directly (the
  // app always provides a client).
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <ConfirmProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/automations/:automationId/edit"
            element={<AutomationEditPage />}
          />
          <Route path="/automations/new" element={<AutomationEditPage />} />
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

describe("AutomationEditPage: saving", () => {
  beforeEach(() => {
    harness.reset();
    harness.setApi("auth.api", { useSession: () => ({ data: null }) });
    harness.hold([MANAGE]);
  });

  it("shows what is required without opening a closed section (DEF-43)", () => {
    const { container, getByRole } = renderPage({ url: "/automations/new" });
    expect(getByRole("button", { name: "Create automation" })).toBeTruthy();
    expect(getByRole("button", { name: /^Advanced/ }).getAttribute("aria-expanded")).toBe("false");
    for (const id of ["name", "runAs"]) {
      expect(container.querySelector(`#${id}`)?.closest("[hidden]") ?? null).toBeNull();
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("names what is missing in the save bar after a save, once (DEF-42)", async () => {
    const { getByRole, findByText, queryByText } = renderPage({ url: "/automations/new" });
    expect(queryByText("Fix before saving:")).toBeNull();
    fireEvent.click(getByRole("button", { name: "Create automation" }));
    expect(await findByText("Fix before saving:")).toBeTruthy();
    expect(harness.calls.filter((call) => call.procedure.endsWith("createAutomation"))).toEqual([]);
  });

  it("does not offer to save a saved automation nothing changed in (DEF-52)", async () => {
    harness.setQueryData({
      "automation.getAutomation": {
        id: "a1",
        name: "Page the team",
        status: "enabled",
        runAs: "app-1",
        definition: {
          name: "Page the team",
          triggers: [{ id: "opened", event: "incident.created" }],
          conditions: [],
          actions: [{ stop: { reason: "done" } }],
          mode: "single",
          concurrency_scope: "automation",
          max_runs: 10,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const { findByRole } = renderPage();
    const save = await findByRole("button", { name: "No changes" });
    expect(save).toHaveProperty("disabled", true);
  });
});
