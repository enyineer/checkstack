import { useState, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { Pencil, Trash2 } from "lucide-react";
import { CardListControls, type ListSort } from "../src/components/DataTable/CardListControls";
import { ListCard } from "../src/components/DataTable/ListCard";
import { ListName } from "../src/components/DataTable/ListName";
import { ListStatus } from "../src/components/DataTable/ListStatus";
import { teamColumn, type ListColumns, type ListStatusColumn } from "../src/components/DataTable";

/** The parts `DataTable` builds its cards and cells from. Use `DataTable` itself. */
const meta: Meta = { title: "Components/Data/ListCard" };

export default meta;
type Story = StoryObj;

interface Service {
  name: string;
  team: string;
}

const service: Service = { name: "checkout", team: "Payments" };
const name = {
  text: (row: Service) => row.name,
  to: () => "/services/1",
  description: () => "Takes payments",
};
const status: ListStatusColumn<Service> = {
  value: () => ({ status: "degraded", word: "Degraded" }),
};
const columns: ListColumns<Service> = {
  name,
  status,
  facts: [teamColumn({ teams: (row) => [row.team] })],
  actions: () => ({
    primary: { label: "Edit", icon: Pencil, onClick: () => {} },
    more: [{ label: "Delete", icon: Trash2, tone: "destructive", onClick: () => {} }],
  }),
};

/** Tick it, or leave it as it is. */
export const Selectable: Story = {
  render: function SelectableStory(): ReactElement {
    const [selected, setSelected] = useState(true);
    return (
      <div className="max-w-sm">
        <ListCard
          row={service}
          columns={columns}
          selected={selected}
          onSelectedChange={setSelected}
        />
      </div>
    );
  },
};

/** The name and the status look the same in a table cell and on a card. */
export const NameAndStatus: Story = {
  render: () => (
    <div className="max-w-sm space-y-3 rounded-lg border border-border bg-card p-3 text-sm">
      <ListName column={name} row={service} />
      <ListStatus column={status} row={service} />
    </div>
  ),
};

/** Sorted by a column, with the button that turns the order around. */
export const Controls: Story = {
  render: function ControlsStory(): ReactElement {
    const [sort, setSort] = useState<ListSort>({ columnId: "name", descending: false });
    const [all, setAll] = useState(false);
    return (
      <div className="max-w-md">
        <CardListControls
          sortOptions={[
            { id: "name", label: "Name" },
            { id: "team", label: "Owning team" },
          ]}
          sort={sort}
          onSortChange={setSort}
          selectAll={{ checked: all, onChange: setAll }}
        />
      </div>
    );
  },
};
