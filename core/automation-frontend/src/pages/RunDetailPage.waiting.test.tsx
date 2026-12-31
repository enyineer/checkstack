import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { Route, Routes, Navigate } from "react-router";
import { adminPersona, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { AutomationApi, type AutomationRun } from "@checkstack/automation-common";
import { RunDetailPage } from "./RunDetailPage";

const waiting: AutomationRun = {
  id: "r1",
  automationId: "a1",
  triggerId: "t",
  triggerEventId: "incident.created",
  triggerPayload: {},
  contextKey: null,
  failedSteps: 0,
  status: "pending",
  startedAt: new Date("2026-01-01T00:00:00Z"),
  queuedAt: new Date("2026-01-01T00:00:00Z"),
};

describe("a run that waits for the run before it", () => {
  it("says so and can be canceled", async () => {
    const canceled: unknown[] = [];
    const view = await renderPlugin({
      ui: (
        <Routes>
          <Route path="/" element={<Navigate to="/automations/a1/runs/r1" replace />} />
          <Route path="/automations/:automationId/runs/:runId" element={<RunDetailPage />} />
        </Routes>
      ),
      as: adminPersona(),
      apis: [
        mockApi(AutomationApi, {
          getRun: async () => ({ run: waiting, steps: [], artifacts: [] }),
          listTriggers: async () => ({ items: [], total: 0 }) as never,
          cancelRun: async (input) => {
            canceled.push(input);
            return { success: true };
          },
        }),
      ],
    });
    await view.findByText("Waiting for the run before it");
    expect(view.getByText(/Waiting since/)).toBeTruthy();
    expect(view.queryByText(/took/)).toBeNull();
    expect(view.getByText("This run has not started yet.")).toBeTruthy();
    expect(view.queryByText("This run did nothing.")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Cancel run" }));
    await waitFor(() => expect(canceled).toEqual([{ id: "r1", automationId: "a1" }]));
  });
});
