import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { Navigate, Route, Routes } from "react-router";
import {
  adminPersona,
  cleanup,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import * as realUi from "@checkstack/ui";
import { AutomationApi, type Automation } from "@checkstack/automation-common";

// Monaco does not run here.
const realUiModule = { ...realUi };
mock.module("@checkstack/ui", () => ({ ...realUiModule, CodeEditor: () => null }));
afterAll(() => {
  mock.module("@checkstack/ui", () => realUiModule);
});

const { AutomationEditPage } = await import("./AutomationEditPage");

afterEach(() => cleanup());

async function renderPage(skippedEvents?: Automation["skippedEvents"]) {
  const stored: Automation = {
    id: "a1",
    name: "Page the team",
    status: "enabled",
    runAs: "app-1",
    definition: {
      name: "Page the team",
      triggers: [{ id: "opened", event: "incident.created" }],
      conditions: [],
      actions: [{ id: "end", stop: { reason: "done" } }],
      mode: "single",
      concurrency_scope: "automation",
      max_runs: 10,
    },
    ...(skippedEvents ? { skippedEvents } : {}),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
  return await renderPlugin({
    ui: (
      <Routes>
        <Route path="/" element={<Navigate to="/automations/a1" replace />} />
        <Route path="/automations/:automationId" element={<AutomationEditPage />} />
      </Routes>
    ),
    as: adminPersona(),
    apis: [
      mockApi(AutomationApi, {
        getAutomation: async () => stored,
        validateDefinition: async () => ({ valid: true, errors: [], warnings: [] }) as never,
        listTriggers: async () => ({ items: [], total: 0 }) as never,
        listActions: async () => ({ items: [], total: 0 }) as never,
      }),
    ],
  });
}

describe("AutomationEditPage: skipped events", () => {
  it("says how many events were skipped and leads to the setting", async () => {
    const view = await renderPage({ count: 3, lastAt: new Date("2026-02-01T10:00:00Z") });
    await view.findByText(/Skipped 3 events while a run was active, last at/);
    expect(view.queryByRole("combobox", { name: "If it is already running" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "If it is already running" }));
    await waitFor(() => expect(document.activeElement?.id).toBe("mode"));
  });

  it("says nothing while none was skipped", async () => {
    const view = await renderPage();
    await view.findByText("What happens when it is already running");
    expect(view.queryByText(/while a run was active/)).toBeNull();
  });
});
