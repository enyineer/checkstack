import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import {
  IncidentsDtoSchema,
  statusWidgetRenderer,
} from "@checkstack/status-page-common";
import { IncidentsRenderer } from "./IncidentsWidget";
import { incidentStatusPageExtensions } from "./extensions";

afterEach(() => cleanup());

const MENTION = "[Database upgrade](checkstack:maintenance/abc-123)";

const ACTIVE = {
  id: "inc-1",
  title: "Checkout errors",
  status: "monitoring",
  severity: "major",
  systems: ["Payments"],
  startedAt: "2026-07-01T00:00:00Z",
  updates: [{ message: `Caused by ${MENTION}`, at: "2026-07-01T01:00:00Z" }],
};
const RESOLVED = {
  id: "inc-2",
  title: "Old outage",
  status: "resolved",
  severity: "critical",
  systems: ["Payments"],
  startedAt: "2026-06-01T00:00:00Z",
  resolvedAt: "2026-06-01T02:00:00Z",
  updates: [],
};

function renderIncidents(
  props: Partial<React.ComponentProps<typeof IncidentsRenderer>> & {
    incidents?: unknown[];
  },
) {
  const { incidents = [ACTIVE], ...rest } = props;
  const data = IncidentsDtoSchema.parse({ incidents });
  const result = render(<IncidentsRenderer data={data} {...rest} />);
  return within(result.container);
}

describe("incidents renderer", () => {
  it("shows the all-clear when no incident is active", () => {
    const q = renderIncidents({ incidents: [] });
    expect(q.getByText("No active incidents.")).toBeTruthy();
  });

  it("renders an active incident with severity, lifecycle and affected systems", () => {
    const q = renderIncidents({});
    expect(q.getByText("Checkout errors")).toBeTruthy();
    // The pill shows the owner-supplied label, else the raw severity (CSS capitalizes it).
    expect(q.getByText("Major")).toBeTruthy();
    expect(q.getByText("Monitoring")).toBeTruthy();
    expect(q.getByText("Affected systems: Payments")).toBeTruthy();
  });

  it("lists a resolved incident under the recently-resolved header", () => {
    const q = renderIncidents({ incidents: [ACTIVE, RESOLVED] });
    expect(q.getByText("Recently resolved")).toBeTruthy();
    expect(q.getByText("Old outage")).toBeTruthy();
  });

  it("links titles to the incident detail page through the buildDetailHref prop", () => {
    const seen: Array<{ kind: string; id: string }> = [];
    const q = renderIncidents({
      incidents: [ACTIVE, RESOLVED],
      buildDetailHref: ({ kind, id }) => {
        seen.push({ kind, id });
        return `/${kind}/${id}`;
      },
    });
    expect(q.getByRole("link", { name: "Checkout errors" }).getAttribute("href")).toBe(
      "/incident/inc-1",
    );
    expect(q.getByRole("link", { name: "Old outage" }).getAttribute("href")).toBe(
      "/incident/inc-2",
    );
    expect(seen.every((s) => s.kind === "incident")).toBe(true);
  });

  it("renders titles as plain text when detail linking is unavailable (builder preview)", () => {
    const q = renderIncidents({});
    expect(q.queryByRole("link", { name: "Checkout errors" })).toBeNull();
  });

  it("renders a resolved mention in an update as a link", () => {
    const q = renderIncidents({ resolveMention: () => "/view/acme/maintenance/abc-123" });
    expect(
      q.getByRole("link", { name: "Database upgrade" }).getAttribute("href"),
    ).toBe("/view/acme/maintenance/abc-123");
  });

  it("renders an unresolved mention in an update as plain text", () => {
    // The confidentiality direction: a reference this page does not publish
    // must not become a link, because a dead link still confirms it exists.
    const q = renderIncidents({ resolveMention: () => undefined });
    expect(q.getByText(/Database upgrade/)).toBeTruthy();
    expect(q.queryByRole("link", { name: "Database upgrade" })).toBeNull();
  });

  it("renders mentions as plain text when the host provides no resolver", () => {
    const q = renderIncidents({});
    expect(q.queryByRole("link", { name: "Database upgrade" })).toBeNull();
  });
});

describe("incident status-page contribution", () => {
  const [renderer, detail] = incidentStatusPageExtensions;

  it("keeps the persisted widget type id (statuspage namespace)", () => {
    expect(renderer?.metadata).toMatchObject({ widgetTypeId: "statuspage.incidents" });
  });

  it("contributes the detail page of the kind the widget links to", () => {
    expect(detail?.metadata).toMatchObject({ kind: "incident" });
  });

  it("draws nothing for data that does not match the DTO schema", () => {
    const Guarded = statusWidgetRenderer({
      dtoSchema: IncidentsDtoSchema,
      component: IncidentsRenderer,
    });
    const result = render(<Guarded data={{ incidents: "nope" }} />);
    expect(result.container.innerHTML).toBe("");
  });
});
