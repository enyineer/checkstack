import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import {
  StatusPageApi,
  statusPageAccess,
  type PublicEventDetailContext,
} from "@checkstack/status-page-common";
import { PublicMaintenanceDetailView } from "./MaintenanceDetailView";

afterEach(() => cleanup());

/** Anonymous visitors hold the published-page rule by default. */
const anonymous = () =>
  guestPersona({ rules: [statusPageAccess.published.qualifiedId] });

const CONTEXT: PublicEventDetailContext = {
  slug: "acme",
  id: "inc-1",
  backHref: "/status",
  buildDetailHref: ({ kind, id }) => `/${kind}/${id}`,
};

const WINDOW = {
  id: "inc-1",
  title: "Database upgrade",
  status: "in_progress",
  startAt: "2026-07-01T00:00:00Z",
  endAt: "2026-07-01T04:00:00Z",
  systems: ["Payments"],
  description: "Rolling **restart**.",
  updates: [
    { message: "Half done.", statusChange: "in_progress", at: "2026-07-01T01:00:00Z" },
  ],
};

describe("public maintenance detail page", () => {
  it("renders the window, its description and its update history", async () => {
    const view = await renderPlugin({
      ui: <PublicMaintenanceDetailView {...CONTEXT} />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedMaintenance: async () => WINDOW,
          getPublishedStatusPage: async () =>
            ({ title: "Acme status", theme: {} }) as never,
          resolvePublicMentions: async () => ({ refs: [] }),
        }),
      ],
    });
    expect(await view.findByRole("heading", { name: "Database upgrade" })).toBeTruthy();
    // The detail view keeps the status page's identity.
    expect(await view.findByText("Acme status")).toBeTruthy();
    expect(view.getByText("Affected systems: Payments")).toBeTruthy();
    expect(view.getByText("Half done.")).toBeTruthy();
    expect(view.getByRole("link", { name: /Back to status page/ }).getAttribute("href")).toBe(
      "/status",
    );
  });

  it("says not found for an item the page does not publish", async () => {
    const view = await renderPlugin({
      ui: <PublicMaintenanceDetailView {...CONTEXT} />,
      as: anonymous(),
      apis: [mockApi(StatusPageApi, { getPublishedMaintenance: async () => null })],
    });
    expect(await view.findByText("Maintenance not found")).toBeTruthy();
  });

  it("shows a failed read as an error, never as not found", async () => {
    const view = await renderPlugin({
      ui: <PublicMaintenanceDetailView {...CONTEXT} />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedMaintenance: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(view.queryByText("Maintenance not found")).toBeNull();
  });
});
