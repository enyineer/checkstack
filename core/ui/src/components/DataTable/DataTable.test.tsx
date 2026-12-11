import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { DataTable } from "./DataTable";
import type { DataTableColumn } from "./types";

afterEach(() => cleanup());

interface Row {
  id: string;
  name: string;
}

const columns: DataTableColumn<Row>[] = [
  { id: "status", header: "Status", width: "5rem", cell: () => "ok" },
  { id: "name", header: "Name", cell: (row) => row.name },
];
const data: Row[] = [{ id: "1", name: "First" }];

describe("DataTable fixedLayout", () => {
  it("sizes columns from their declared width when set", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} fixedLayout />,
    );
    expect(container.querySelector("table")?.className).toContain("table-fixed");
    expect(container.querySelector("th")?.style.width).toBe("5rem");
  });

  it("never gets narrower than its columns, so a narrow screen scrolls instead of squeezing", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} fixedLayout />,
    );
    const table = container.querySelector("table");
    expect(table?.className).toContain("min-w-[var(--dt-min)]");
    expect(table?.style.getPropertyValue("--dt-min")).toBe("calc(5rem + 12rem)");
  });

  it("keeps the content-sized layout by default", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} />,
    );
    expect(container.querySelector("table")?.className).not.toContain("table-fixed");
  });
});
