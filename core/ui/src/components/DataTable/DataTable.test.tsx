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
  { id: "name", header: "Name", headClassName: "w-40", cell: (row) => row.name },
];
const data: Row[] = [{ id: "1", name: "First" }];

describe("DataTable fixedLayout", () => {
  it("sizes columns from their header classes when set", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} fixedLayout />,
    );
    expect(container.querySelector("table")?.className).toContain("table-fixed");
    expect(container.querySelector("th")?.className).toContain("w-40");
  });

  it("keeps the content-sized layout by default", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} />,
    );
    expect(container.querySelector("table")?.className).not.toContain("table-fixed");
  });
});
