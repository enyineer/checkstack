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
import { PublicIncidentDetailView } from "./IncidentDetailView";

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

const INCIDENT = {
  id: "inc-1",
  title: "Checkout errors",
  status: "identified",
  severity: "major",
  systems: ["Payments"],
  startedAt: "2026-07-01T00:00:00Z",
  description: "Customers see **errors**.",
  updates: [
    { message: "We found the cause.", statusChange: "identified", at: "2026-07-01T01:00:00Z" },
  ],
};

describe("public incident detail page", () => {
  it("renders the incident, its description and its update history", async () => {
    const view = await renderPlugin({
      ui: <PublicIncidentDetailView {...CONTEXT} />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedIncident: async () => INCIDENT,
          getPublishedStatusPage: async () =>
            ({ title: "Acme status", theme: {} }) as never,
          resolvePublicMentions: async () => ({ refs: [] }),
        }),
      ],
    });
    expect(await view.findByRole("heading", { name: "Checkout errors" })).toBeTruthy();
    // The detail view keeps the status page's identity.
    expect(await view.findByText("Acme status")).toBeTruthy();
    expect(view.getByText("Affected systems: Payments")).toBeTruthy();
    expect(view.getByText("We found the cause.")).toBeTruthy();
    expect(view.getByRole("link", { name: /Back to status page/ }).getAttribute("href")).toBe(
      "/status",
    );
  });

  it("says not found for an item the page does not publish", async () => {
    const view = await renderPlugin({
      ui: <PublicIncidentDetailView {...CONTEXT} />,
      as: anonymous(),
      apis: [mockApi(StatusPageApi, { getPublishedIncident: async () => null })],
    });
    expect(await view.findByText("Incident not found")).toBeTruthy();
  });

  it("shows a failed read as an error, never as not found", async () => {
    const view = await renderPlugin({
      ui: <PublicIncidentDetailView {...CONTEXT} />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedIncident: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(view.queryByText("Incident not found")).toBeNull();
  });
});
