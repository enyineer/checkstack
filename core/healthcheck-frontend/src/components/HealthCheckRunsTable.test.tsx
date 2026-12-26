import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { MemoryRouter } from "react-router";
import { cleanup, fireEvent, render } from "@testing-library/react";
import {
  HealthCheckRunsTable,
  type HealthCheckRunDetailed,
} from "./HealthCheckRunsTable";

afterEach(() => cleanup());

const run: HealthCheckRunDetailed = {
  id: "r1",
  configurationId: "c1",
  configurationName: "Checkout probe",
  systemId: "s1",
  status: "unhealthy",
  timestamp: new Date("2026-03-04T10:00:00Z"),
};

const renderTable = ({
  subjects,
  onRowSelect,
}: {
  subjects?: { systemNames: ReadonlyMap<string, string>; showCheck?: boolean };
  onRowSelect?: (run: HealthCheckRunDetailed) => void;
}) =>
  render(
    <MemoryRouter>
      <HealthCheckRunsTable
        runs={[run]}
        loading={false}
        environmentLabels={[]}
        subjects={subjects}
        onRowSelect={onRowSelect}
      />
    </MemoryRouter>,
  );

describe("HealthCheckRunsTable", () => {
  it("names a run by its check and shows the system as a fact on a page of many checks", () => {
    const view = renderTable({
      subjects: { systemNames: new Map([["s1", "Shop"]]) },
    });
    expect(view.getAllByRole("link", { name: "Checkout probe" }).length).toBeGreaterThan(0);
    expect(view.getAllByText("Shop").length).toBeGreaterThan(0);
  });

  it("names a run by its system on a page about one check", () => {
    const view = renderTable({
      subjects: { systemNames: new Map([["s1", "Shop"]]), showCheck: false },
    });
    expect(view.getAllByRole("link", { name: "Shop" }).length).toBeGreaterThan(0);
    expect(view.queryByText("Checkout probe")).toBeNull();
  });

  it("opens a run when its row is clicked", () => {
    const onRowSelect = mock((_run: HealthCheckRunDetailed) => {});
    const view = renderTable({ onRowSelect });
    fireEvent.click(view.getAllByRole("row")[1]!);
    expect(onRowSelect.mock.calls.map(([selected]) => selected.id)).toEqual(["r1"]);
  });

  // BC-62: a row said "Failed" and nothing else.
  it("says in the row what failed and why, with the result word of the run's own page", () => {
    const failed: HealthCheckRunDetailed = {
      ...run,
      result: {
        status: "unhealthy",
        metadata: { connected: false, transport: { stage: "connect", message: "connect ECONNREFUSED", target: "db:5432" } },
      },
    };
    const view = render(
      <MemoryRouter>
        <HealthCheckRunsTable runs={[failed]} loading={false} environmentLabels={[]} />
      </MemoryRouter>,
    );
    expect(view.getAllByText("Could not complete").length).toBeGreaterThan(0);
    expect(view.getAllByText(/connection refused/).length).toBeGreaterThan(0);
  });

  it("tells an empty list from a filtered one", () => {
    const renderEmpty = (filtered: boolean) =>
      render(
        <MemoryRouter>
          <HealthCheckRunsTable runs={[]} loading={false} environmentLabels={[]} filtered={filtered} />
        </MemoryRouter>,
      );
    expect(renderEmpty(false).getAllByText("Runs appear once a check is assigned to a system.").length).toBeGreaterThan(0);
    cleanup();
    expect(renderEmpty(true).queryByText("Runs appear once a check is assigned to a system.")).toBeNull();
  });
});
