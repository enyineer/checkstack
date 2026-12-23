import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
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
const noun = { singular: "row", plural: "rows" };
const data: Row[] = [{ id: "1", name: "First" }];

describe("DataTable fixedLayout", () => {
  it("sizes columns from their declared width when set", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} noun={noun} fixedLayout />,
    );
    expect(container.querySelector("table")?.className).toContain("table-fixed");
    expect(container.querySelector("th")?.style.width).toBe("5rem");
  });

  it("never gets narrower than its columns, so a narrow screen scrolls instead of squeezing", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} noun={noun} fixedLayout />,
    );
    const table = container.querySelector("table");
    expect(table?.style.minWidth).toBe("calc(5rem + 12rem)");
  });

  it("keeps the content-sized layout by default", () => {
    const { container } = render(
      <DataTable data={data} columns={columns} getRowId={(row) => row.id} noun={noun} />,
    );
    expect(container.querySelector("table")?.className).not.toContain("table-fixed");
  });
});

describe("DataTable onRowClick", () => {
  const withControls: DataTableColumn<Row>[] = [
    ...columns,
    {
      id: "actions",
      header: "Actions",
      cell: () => (
        <>
          <button type="button">Delete</button>
          <a href="/row/1">Open</a>
          <span data-testid="plain">plain</span>
        </>
      ),
    },
  ];

  it("fires from empty cell space but not from a nested button or link", () => {
    const onRowClick = mock(() => {});
    const view = render(
      <DataTable
        data={data}
        columns={withControls}
        getRowId={(row) => row.id} noun={noun}
        onRowClick={onRowClick}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Delete" }));
    fireEvent.click(view.getByRole("link", { name: "Open" }));
    expect(onRowClick).not.toHaveBeenCalled();
    fireEvent.click(view.getByTestId("plain"));
    fireEvent.click(view.getByText("First"));
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });
});
