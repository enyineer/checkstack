import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { Navigate, Route, Routes } from "react-router";
import {
  adminPersona,
  cleanup,
  mockApi,
  renderPlugin,
  typeInto,
} from "@checkstack/test-utils-frontend";
import { AutomationApi, type AutomationListItem, type AutomationRun } from "@checkstack/automation-common";
import { AutomationsListPanel } from "./AutomationsListPanel";
import { RunsPage } from "./RunsPage";

afterEach(() => cleanup());

const automation = (n: number): AutomationListItem => ({
  id: `a${n}`,
  name: `Automation ${n}`,
  status: "enabled",
  runAs: "app",
  definition: {
    name: `Automation ${n}`,
    triggers: [{ event: "incident.created" }],
    conditions: [],
    actions: [],
    mode: "single",
    concurrency_scope: "automation",
    max_runs: 10,
  },
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
});

const run = (n: number): AutomationRun => ({
  id: `r${n}`,
  automationId: "a1",
  triggerId: "t",
  triggerEventId: "incident.created",
  triggerPayload: {},
  contextKey: null,
  failedSteps: 0,
  status: "success",
  startedAt: new Date("2026-01-01T00:00:00Z"),
});

/** A server that pages `all` like the real list procedures. */
const pageOf = <T,>({ all, limit = 20, offset = 0 }: { all: T[]; limit?: number; offset?: number }) => ({
  items: all.slice(offset, offset + limit),
  total: all.length,
  limit,
  offset,
});

describe("Automations list", () => {
  const renderList = (toggle?: () => Promise<{ success: boolean }>) => {
    const all = Array.from({ length: 101 }, (_, i) => automation(i + 1));
    return renderPlugin({
      ui: <AutomationsListPanel />,
      as: adminPersona(),
      apis: [
        mockApi(AutomationApi, {
          listAutomations: async (input) => pageOf({ all, ...input }),
          listTriggers: async () => ({ items: [], total: 0 }) as never,
          ...(toggle ? { toggleAutomation: toggle as never } : {}),
        }),
      ],
    });
  };

  it("finds an automation past the first hundred", async () => {
    const view = await renderList();
    await view.findByRole("link", { name: "Automation 1" });
    typeInto({ element: view.getByRole("searchbox"), value: "Automation 101" });
    await waitFor(() => expect(view.queryByRole("link", { name: "Automation 1" })).toBeNull());
    expect(view.getByRole("link", { name: "Automation 101" })).toBeTruthy();
  });

  it("flips the switch before the server has answered", async () => {
    const view = await renderList(() => new Promise(() => {}));
    const toggle = await view.findByRole("switch", { name: "Automation 101: on or off" });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(
        view.getByRole("switch", { name: "Automation 101: on or off" }).getAttribute("aria-checked"),
      ).toBe("false"),
    );
  });
});

describe("Runs of an automation", () => {
  it("shows no start time for a run that waits for the run before it", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const waiting: AutomationRun = { ...run(1), status: "pending", queuedAt: at, startedAt: at };
    const view = await renderPlugin({
      ui: (
        <Routes>
          <Route path="/" element={<Navigate to="/automations/a1/runs" replace />} />
          <Route path="/automations/:automationId/runs" element={<RunsPage />} />
        </Routes>
      ),
      as: adminPersona(),
      apis: [
        mockApi(AutomationApi, {
          getAutomation: async () => automation(1),
          listTriggers: async () => ({ items: [], total: 0 }) as never,
          listRuns: async (input) => pageOf({ all: [waiting], ...input }),
        }),
      ],
    });
    await view.findByText("Not started");
    expect(view.container.querySelector("tbody")?.textContent).not.toContain("ago");
  });

  it("loads the runs past the first page", async () => {
    const all = Array.from({ length: 60 }, (_, i) => run(i + 1));
    const view = await renderPlugin({
      ui: (
        <Routes>
          <Route path="/" element={<Navigate to="/automations/a1/runs" replace />} />
          <Route path="/automations/:automationId/runs" element={<RunsPage />} />
        </Routes>
      ),
      as: adminPersona(),
      apis: [
        mockApi(AutomationApi, {
          getAutomation: async () => automation(1),
          listTriggers: async () => ({ items: [], total: 0 }) as never,
          listRuns: async (input) => pageOf({ all, ...input }),
        }),
      ],
    });
    await view.findByText("Showing 50 of 60 runs");
    fireEvent.click(view.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(view.queryByText(/Showing 50/)).toBeNull());
    expect(view.container.querySelectorAll("tbody tr").length).toBe(60);
  });
});
