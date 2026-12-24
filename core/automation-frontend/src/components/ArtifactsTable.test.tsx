import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ArtifactRow } from "../pages/artifacts.logic";
import { ArtifactsTable } from "./ArtifactsTable";
import { ArtifactDataView } from "./ArtifactDataView";

function row(overrides: Partial<ArtifactRow> = {}): ArtifactRow {
  return {
    id: "art-1",
    typeLabel: "Incident",
    key: { kind: "link", label: "checkout-api", href: "/systems/sys-1" },
    state: "open",
    closedAt: undefined,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    runId: "run-1",
    runHref: "/automations/auto-1/runs/run-1",
    data: { incidentId: "inc-42" },
    schema: undefined,
    ...overrides,
  };
}

const renderTable = (rows: ArtifactRow[]) =>
  render(
    <MemoryRouter>
      <ArtifactsTable rows={rows} />
    </MemoryRouter>,
  );

describe("ArtifactsTable", () => {
  it("renders a table with type, key link, state and run link", () => {
    const { getByRole } = renderTable([row()]);
    const table = getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toEqual(["Details", "Status", "What", "About", "Created", "Actions"]);
    expect(
      within(table).getByRole("link", { name: "checkout-api" }).getAttribute("href"),
    ).toBe("/systems/sys-1");
    expect(
      within(table).getByRole("link", { name: "Open run" }).getAttribute("href"),
    ).toBe("/automations/auto-1/runs/run-1");
    expect(within(table).getByText("Open")).toBeTruthy();
  });

  it("shows a raw key as text and a closed artifact's closed time", () => {
    const closedAt = new Date("2026-12-02T10:00:00Z");
    const { getByRole } = renderTable([
      row({ key: { kind: "text", text: "OPS-12" }, state: "closed", closedAt }),
    ]);
    const table = getByRole("table");
    expect(within(table).getByText("OPS-12")).toBeTruthy();
    expect(within(table).getByText("Closed")).toBeTruthy();
    expect(
      table.querySelector(`time[datetime="${closedAt.toISOString()}"]`),
    ).not.toBeNull();
  });

  it("expands a row to its data and collapses it again", () => {
    const { getByRole } = renderTable([row()]);
    const table = getByRole("table");
    const toggle = within(table).getByRole("button", { name: "Show details of Incident" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(table).queryByText("inc-42")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(table).getByRole("term").textContent).toBe("Incident");
    expect(within(table).getByText("inc-42")).toBeTruthy();

    fireEvent.click(within(table).getByRole("button", { name: "Hide details of Incident" }));
    expect(within(table).queryByText("inc-42")).toBeNull();
  });

  it("offers a card list for small screens", () => {
    const { getByRole } = renderTable([row()]);
    const list = getByRole("list", { name: "Results" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByRole("link", { name: "checkout-api" })).toBeTruthy();
  });
});

describe("ArtifactDataView", () => {
  it("says when a result has no details", () => {
    const { getByText } = render(<ArtifactDataView data={{}} />);
    expect(getByText("This result has no details.")).toBeTruthy();
  });
});
