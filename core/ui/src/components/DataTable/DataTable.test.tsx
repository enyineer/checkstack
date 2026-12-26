import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { DataTable } from "./DataTable";
import type { ListColumns } from "./list-columns";

afterEach(() => cleanup());

interface Row {
  id: string;
  name: string;
  severity: string;
}

const columns: ListColumns<Row> = {
  status: { value: () => ({ status: "up", word: "Healthy" }) },
  name: { text: (row) => row.name },
  facts: [
    {
      id: "note",
      header: "Note",
      priority: "medium",
      card: true,
      cell: () => <span data-testid="plain">plain</span>,
    },
  ],
};
const noun = { singular: "SLO", plural: "SLOs" };
const data: Row[] = [
  { id: "1", name: "First", severity: "high" },
  { id: "2", name: "Second", severity: "low" },
];
const facets = [
  {
    id: "severity",
    label: "SLO severity",
    value: (row: Row) => row.severity,
    options: [
      { value: "high", label: "High" },
      { value: "low", label: "Low" },
    ],
  },
];
const table = (props: Partial<React.ComponentProps<typeof DataTable<Row>>> = {}) => (
  <MemoryRouter>
    <DataTable data={data} columns={columns} getRowId={(row) => row.id} noun={noun} {...props} />
  </MemoryRouter>
);

describe("DataTable layout", () => {
  it("gives every column its width and the rest to the name", () => {
    const { container } = render(table());
    const heads = [...container.querySelectorAll("th")];
    expect(heads.map((head) => head.textContent)).toEqual(["Status", "Name", "Note"]);
    expect(heads[0]?.style.minWidth).toBe("8rem");
    expect(heads[1]?.style.width).toBe("");
  });

  it("the name column is headed with whose name it is, when the row has none", () => {
    const { getByRole } = render(
      table({ columns: { name: { nameOf: "Automation", text: (row) => row.name } } }),
    );
    expect(getByRole("columnheader", { name: /Automation/ })).toBeTruthy();
  });
});

describe("DataTable words", () => {
  it("marks a name that is an identifier, so it reads as one", () => {
    const { getByTitle } = render(
      table({ columns: { ...columns, name: { text: () => "auth:user-roles:1", identifier: true } }, data: data.slice(0, 1) }),
    );
    const name = getByTitle("auth:user-roles:1");
    expect(name.dataset.idDisplay).toBe("");
    expect(name.className).toContain("font-mono");
  });

  it("builds the search field, the filters and the count from the noun", () => {
    const { getByRole, getByText } = render(table({ searchable: true, facets }));
    const search = getByRole("searchbox", { name: "Search SLOs" });
    expect(search.getAttribute("placeholder")).toBe("Search SLOs");
    // Lower case mid-sentence, but an abbreviation keeps its capitals.
    expect(getByRole("combobox", { name: "Filter by SLO severity" })).toBeTruthy();
    expect(getByText("Any SLO severity")).toBeTruthy();
    expect(getByText("2 SLOs")).toBeTruthy();

    act(() => {
      search.focus();
      fireEvent.focusIn(search);
    });
    fireEvent.change(search, { target: { value: "sec" } });
    fireEvent.keyUp(search);
    expect(getByText("1 of 2 SLOs")).toBeTruthy();
  });
});

describe("DataTable onRowClick", () => {
  it("fires from empty cell space but not from a nested button or link", () => {
    const onRowClick = mock(() => {});
    const onEdit = mock(() => {});
    const view = render(
      table({
        data: data.slice(0, 1),
        onRowClick,
        columns: {
          ...columns,
          name: { text: (row) => row.name, to: () => "/row/1" },
          actions: () => ({ primary: { kind: "edit", onClick: onEdit } }),
        },
      }),
    );
    fireEvent.click(view.getByRole("button", { name: "Edit First" }));
    fireEvent.click(view.getByRole("link", { name: "First" }));
    expect(onRowClick).not.toHaveBeenCalled();
    expect(onEdit).toHaveBeenCalledTimes(1);
    fireEvent.click(view.getByTestId("plain"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });
});
