import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { MaintenanceDtoSchema } from "@checkstack/status-page-common";
import { MaintenanceRenderer } from "./MaintenanceWidget";
import { maintenanceStatusPageExtensions } from "./extensions";

afterEach(() => cleanup());

const MENTION = "[Failover test](checkstack:incident/inc-9)";

const ACTIVE = {
  id: "m-1",
  title: "Database upgrade",
  status: "in_progress",
  startAt: "2026-07-01T00:00:00Z",
  endAt: "2026-07-01T04:00:00Z",
  systems: ["Payments"],
  updates: [{ message: `Related to ${MENTION}`, at: "2026-07-01T01:00:00Z" }],
};
const DONE = {
  id: "m-2",
  title: "Certificate rotation",
  status: "completed",
  startAt: "2026-06-01T00:00:00Z",
  endAt: "2026-06-01T01:00:00Z",
  systems: ["Payments"],
  updates: [],
};

function renderMaintenance(
  props: Partial<React.ComponentProps<typeof MaintenanceRenderer>> & {
    maintenances?: unknown[];
  },
) {
  const { maintenances = [ACTIVE], ...rest } = props;
  const data = MaintenanceDtoSchema.parse({ maintenances });
  const result = render(<MaintenanceRenderer data={data} {...rest} />);
  return within(result.container);
}

describe("maintenance renderer", () => {
  it("says so when nothing is scheduled", () => {
    expect(renderMaintenance({ maintenances: [] }).getByText("No scheduled maintenance.")).toBeTruthy();
  });

  it("renders a window with its lifecycle label and affected systems", () => {
    const q = renderMaintenance({});
    expect(q.getByText("Database upgrade")).toBeTruthy();
    expect(q.getByText("In progress")).toBeTruthy();
    expect(q.getByText("Affected systems: Payments")).toBeTruthy();
  });

  it("lists a completed window under past maintenance", () => {
    const q = renderMaintenance({ maintenances: [ACTIVE, DONE] });
    expect(q.getByText("Past maintenance")).toBeTruthy();
    expect(q.getByText("Certificate rotation")).toBeTruthy();
  });

  it("links titles to the maintenance detail page through the buildDetailHref prop", () => {
    const q = renderMaintenance({
      buildDetailHref: ({ kind, id }) => `/${kind}/${id}`,
    });
    expect(q.getByRole("link", { name: "Database upgrade" }).getAttribute("href")).toBe(
      "/maintenance/m-1",
    );
  });

  it("renders titles as plain text when detail linking is unavailable", () => {
    expect(renderMaintenance({}).queryByRole("link", { name: "Database upgrade" })).toBeNull();
  });

  it("links a resolved mention and leaves an unresolved one as text", () => {
    const linked = renderMaintenance({ resolveMention: () => "/view/acme/incident/inc-9" });
    expect(linked.getByRole("link", { name: "Failover test" }).getAttribute("href")).toBe(
      "/view/acme/incident/inc-9",
    );
    cleanup();
    const plain = renderMaintenance({ resolveMention: () => undefined });
    expect(plain.getByText(/Failover test/)).toBeTruthy();
    expect(plain.queryByRole("link", { name: "Failover test" })).toBeNull();
  });
});

describe("maintenance status-page contribution", () => {
  const [renderer, detail] = maintenanceStatusPageExtensions;

  it("keeps the persisted widget type id (statuspage namespace)", () => {
    expect(renderer?.metadata).toMatchObject({ widgetTypeId: "statuspage.maintenance" });
  });

  it("contributes the detail page of the kind the widget links to", () => {
    expect(detail?.metadata).toMatchObject({ kind: "maintenance" });
  });
});
