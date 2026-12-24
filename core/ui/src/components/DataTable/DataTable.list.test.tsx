import "@checkstack/test-dom-setup";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { DataTable } from "./DataTable";
import {
  shortSystemNames,
  systemsColumn,
  teamColumn,
  timeColumn,
  type ListColumns,
} from "./list-columns";
import type { DataTableProps } from "./types";

interface Service {
  id: string;
  name: string;
  team: string;
  region: string;
  checkedAt: string | null;
}

const services: Service[] = [
  { id: "1", name: "api", team: "Platform", region: "eu", checkedAt: "2026-01-02T10:00:00Z" },
  { id: "2", name: "billing", team: "Payments", region: "us", checkedAt: null },
];

const onEdit = mock((_id: string) => {});
const onDelete = mock((_id: string) => {});

const columns: ListColumns<Service> = {
  status: { value: () => ({ status: "up", word: "Up" }), filterValue: () => "up" },
  name: { text: (s) => s.name, to: (s) => `/services/${s.id}` },
  facts: [
    { id: "region", header: "Region", cell: (s) => s.region, priority: "high", card: true },
    teamColumn({ teams: (s) => [s.team] }),
    timeColumn({ id: "checked", header: "Last run", value: (s) => s.checkedAt }),
    { id: "id", header: "Number", cell: (s) => `#${s.id}`, priority: "low", card: true },
    { id: "note", header: "Note", cell: () => "note", priority: "low", card: false },
  ],
  actions: (s) => ({
    primary: { label: "Edit", icon: Pencil, onClick: () => onEdit(s.id) },
    more: [{ label: "Delete", icon: Trash2, tone: "danger", onClick: () => onDelete(s.id) }],
  }),
};
const noun = { singular: "service", plural: "services" };

// The DOM of the tests has no layout, so the width of the list is given here.
let listWidth = 0;
/** What a drawn table needs beyond its box. */
let overflow = 0;
/** What the drawn table is wide whatever the list is, when set. */
let listOverflow: number | undefined;
const saved = {
  clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth"),
  scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth"),
  offsetWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth"),
};
beforeEach(() => {
  listWidth = 1400;
  overflow = 0;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => listWidth,
  });
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
    configurable: true,
    get: () => Math.max(listWidth, listOverflow ?? listWidth + overflow),
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 400,
  });
});
afterEach(() => {
  listOverflow = undefined;
  cleanup();
  onEdit.mockClear();
  for (const [name, descriptor] of Object.entries(saved)) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, name);
  }
});

type Overrides = Partial<
  Pick<
    DataTableProps<Service>,
    "data" | "emptyState" | "narrowed" | "onClearFilters" | "filterExtras" | "sortable" | "view" | "noResultsHint" | "surface"
  >
>;
const show = (props: Overrides = {}, listColumns = columns) =>
  render(
    <MemoryRouter>
      <DataTable
        data={services}
        columns={listColumns}
        noun={noun}
        getRowId={(s) => s.id}
        {...props}
      />
    </MemoryRouter>,
  );
const headers = (container: HTMLElement) =>
  [...container.querySelectorAll("th")].map((th) => th.textContent);

describe("a list picks its layout from its own width", () => {
  it("shows every column, status first and actions last, when there is room", () => {
    const { container } = show();
    expect(headers(container)).toEqual([
      "Status", "Name", "Region", "Owning team", "Last run", "Number", "Note", "Actions",
    ]);
  });

  it("drops low-priority columns first and keeps the actions", () => {
    listWidth = 1000;
    const { container } = show();
    expect(headers(container)).toEqual(["Status", "Name", "Region", "Last run", "Actions"]);
  });

  it("goes on dropping when a long word needs more than its column declared", () => {
    listWidth = 1000;
    overflow = 60;
    const { container } = show();
    // Nothing fits in this DOM, so it ends at cards: never a sideways scroll.
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("comes back from a measured overflow when the list gets wider", () => {
    // The table needs 1300px, more than its columns say.
    listOverflow = 1300;
    listWidth = 1250;
    const view = show();
    expect(view.container.querySelector("table")).toBeNull();
    listWidth = 1400;
    view.rerender(
      <MemoryRouter>
        <DataTable data={[...services]} columns={columns} noun={noun} getRowId={(s) => s.id} />
      </MemoryRouter>,
    );
    expect(headers(view.container)).toHaveLength(8);
  });

  it("measures again for other rows, so one long name does not keep the list narrow", () => {
    listOverflow = 1500;
    const view = show();
    expect(view.container.querySelector("table")).toBeNull();
    // The row with the long name is gone (another page, a filter).
    listOverflow = undefined;
    const redraw = (data: Service[]) =>
      view.rerender(
        <MemoryRouter>
          <DataTable data={data} columns={columns} noun={noun} getRowId={(s) => s.id} />
        </MemoryRouter>,
      );
    // The same rows again (a refresh) keep the layout.
    redraw(services.map((service) => ({ ...service })));
    expect(view.container.querySelector("table")).toBeNull();
    redraw(services.slice(0, 1));
    expect(headers(view.container)).toHaveLength(8);
  });

  it("is cards below 900px, whatever the screen is", () => {
    listWidth = 899;
    const { container } = show();
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });
});

describe("the built-in card", () => {
  const firstCard = () => {
    listWidth = 360;
    const view = show();
    const card = view.getAllByRole("listitem")[0];
    if (!card) throw new Error("no card");
    return { view, card };
  };

  it("has the name as a link, the status and at most three facts with labels", () => {
    const { card } = firstCard();
    const link = within(card).getByRole("link", { name: "api" });
    expect(link.firstElementChild?.className).toContain("line-clamp-2");
    expect(link.getAttribute("href")).toBe("/services/1");
    expect(card.textContent).toContain("Up");
    expect([...card.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual([
      "Region", "Owning team", "Last run",
    ]);
  });

  it("has one labeled button and the rest behind a named menu", () => {
    const { view, card } = firstCard();
    const edit = within(card).getByRole("button", { name: "Edit api" });
    expect(edit.textContent).toBe("Edit");
    fireEvent.click(edit);
    expect(onEdit).toHaveBeenCalledWith("1");
    fireEvent.click(within(card).getByRole("button", { name: "More actions for api" }));
    expect(view.getByRole("menuitem", { name: "Delete" })).toBeDefined();
  });

  it("says in words why an action is off", () => {
    listWidth = 360;
    const { getAllByText } = show({}, {
      ...columns,
      actions: () => ({
        primary: { label: "Edit", icon: Pencil, disabledReason: "Managed in Git", onClick: () => {} },
      }),
    });
    expect(getAllByText("Managed in Git")).toHaveLength(2);
  });
});

describe("actions", () => {
  it("has no actions column when no row offers any", () => {
    const { container } = show({}, { ...columns, actions: () => undefined });
    expect(headers(container)).not.toContain("Actions");
  });
});

describe("sorting", () => {
  it("is offered from two rows up", () => {
    expect(show().getByRole("button", { name: "Name" })).toBeDefined();
    cleanup();
    expect(show({ data: services.slice(0, 1) }).queryByRole("button", { name: "Name" })).toBeNull();
  });

  it("can be turned off for a list that arrives in pages", () => {
    expect(show({ sortable: false }).queryByRole("button", { name: "Name" })).toBeNull();
  });

  it("stays possible on cards", () => {
    listWidth = 360;
    expect(show().getByRole("combobox", { name: "Sort by" })).toBeDefined();
    cleanup();
    expect(
      show({ data: services.slice(0, 1) }).queryByRole("combobox", { name: "Sort by" }),
    ).toBeNull();
  });
});

describe("nothing to show", () => {
  it("no row and no filter: no search box, no filters, but the way to more rows stays", () => {
    const view = show({
      data: [],
      emptyState: <p>No services yet</p>,
      filterExtras: <button type="button">Show resolved</button>,
      view: {
        ariaLabel: "Which services",
        options: [{ value: "open", label: "Open" }, { value: "all", label: "All" }],
        value: "open",
        onValueChange: () => {},
      },
    });
    expect(view.getByText("No services yet")).toBeDefined();
    expect(view.queryByRole("searchbox")).toBeNull();
    expect(view.queryByRole("combobox")).toBeNull();
    expect(view.getByRole("button", { name: "Show resolved" })).toBeDefined();
    expect(view.getByText("Open")).toBeDefined();
  });

  it("a search without a match never says yet, and its button brings the rows back", () => {
    const view = show({ emptyState: <p>No services yet</p>, noResultsHint: "Paused ones are hidden." });
    const search = view.getByRole("searchbox", { name: "Search services" });
    act(() => search.focus());
    fireEvent.input(search, { target: { value: "nothing" } });
    // The field has the focus, where React in the test DOM reads the value on key up.
    fireEvent.keyUp(search);
    expect(view.getByText("No services match")).toBeDefined();
    expect(view.getByText("Paused ones are hidden.")).toBeDefined();
    expect(view.queryByText(/yet/)).toBeNull();
    // Named after what is active: only a search. The other one is the X in the box.
    expect(view.queryByRole("button", { name: "Clear filters" })).toBeNull();
    fireEvent.click(view.getByText("Clear search"));
    expect(view.getByText("api")).toBeDefined();
  });

  it("rows narrowed from outside the table count as filtered", () => {
    const onClearFilters = mock(() => {});
    const view = show({ data: [], narrowed: true, onClearFilters, emptyState: <p>No services yet</p> });
    expect(view.getByText("No services match")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Clear filters" }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });
});

describe("the panel around the list", () => {
  const paddedParts = (view: ReturnType<typeof show>) =>
    [...view.container.querySelectorAll("[data-list] div")].filter((node) =>
      /(?:^| )px-4(?: |$)/.test(node.className),
    ).length;

  it("adds no distance of its own inside a section with padding", () => {
    expect(paddedParts(show({ surface: false }))).toBe(0);
    cleanup();
    listWidth = 360;
    expect(paddedParts(show({ surface: false }))).toBe(0);
  });

  it("keeps the distance where it fills a card from edge to edge", () => {
    expect(paddedParts(show({ surface: "flush" }))).toBe(1);
    cleanup();
    listWidth = 360;
    expect(paddedParts(show({ surface: "flush" }))).toBe(2);
  });
});

describe("the filter row", () => {
  it("starts with the view switch, then the search", () => {
    const onChange = mock((_view: string) => {});
    const view = show({
      view: {
        ariaLabel: "Which services",
        options: [{ value: "open", label: "Open", count: 2 }, { value: "all", label: "All" }],
        value: "open",
        onValueChange: onChange,
      },
    });
    const group = view.getByRole("radiogroup", { name: "Which services" });
    const search = view.getByRole("searchbox");
    expect(group.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(view.getByRole("radio", { name: "All" }));
    expect(onChange).toHaveBeenCalledWith("all");
  });
});

describe("selection", () => {
  function Selectable() {
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(["hidden"]));
    return (
      <MemoryRouter>
        <output>{[...selected].sort().join(",")}</output>
        <DataTable
          data={services}
          columns={columns}
          noun={noun}
          getRowId={(s) => s.id}
          selection={{ selected, onSelectedChange: setSelected, canSelect: (s) => s.id !== "2" }}
        />
      </MemoryRouter>
    );
  }
  for (const width of [1400, 360]) {
    it(`ticks only what may be ticked and keeps hidden rows, at ${width}px`, () => {
      listWidth = width;
      const view = render(<Selectable />);
      expect(view.queryByRole("checkbox", { name: "Select billing" })).toBeNull();
      fireEvent.click(view.getByRole("checkbox", { name: "Select all" }));
      expect(view.getByRole("status").textContent).toBe("1,hidden");
      fireEvent.click(view.getByRole("checkbox", { name: "Select api" }));
      expect(view.getByRole("status").textContent).toBe("hidden");
    });
  }
});

/**
 * A list that cannot make a card must not compile. Each line below fails the
 * typecheck the moment its error disappears.
 */
export const mustNotCompile = (): ListColumns<Service>[] => [
  // @ts-expect-error a list needs a name
  { facts: [] },
  // @ts-expect-error the name is plain text, not an element
  { name: { text: (s) => <b>{s.name}</b> } },
  // @ts-expect-error a fact says whether it is on the card
  { name: columns.name, facts: [{ id: "a", header: "A", cell: () => "a", priority: "low" }] },
  // @ts-expect-error a fact says when it may disappear
  { name: columns.name, facts: [{ id: "a", header: "A", cell: () => "a", card: true }] },
  // @ts-expect-error the heading is also the label on the card
  { name: columns.name, facts: [{ id: "a", header: <i />, cell: () => "a", priority: "low", card: true }] },
  // @ts-expect-error a width is data in rem
  { name: { text: (s) => s.name, width: "20%" } },
  // @ts-expect-error an action does something or leads somewhere, not both
  { name: columns.name, actions: () => ({ primary: { label: "Edit", icon: Pencil, to: "/", onClick: () => {} } }) },
];

describe("systemsColumn", () => {
  it("names two systems and counts the rest", () => {
    expect(shortSystemNames({ names: [] })).toBe("");
    expect(shortSystemNames({ names: ["Auth"] })).toBe("Auth");
    expect(shortSystemNames({ names: ["Auth", "Billing"] })).toBe("Auth, Billing");
    expect(shortSystemNames({ names: ["Auth", "Billing", "Catalog", "Docs"] })).toBe(
      "Auth, Billing, +2 more",
    );
  });

  it("finds a system by name even when the cell only counts it", () => {
    const column = systemsColumn<{ names: string[] }>({ names: (row) => row.names });
    expect(column.searchValue?.({ names: ["Auth", "Billing", "Catalog"] })).toContain("Catalog");
  });
});
