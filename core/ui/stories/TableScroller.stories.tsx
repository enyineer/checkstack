import type { Meta, StoryObj } from "@storybook/react";
import { TableScroller } from "../src/components/TableScroller";

const meta: Meta<typeof TableScroller> = {
  title: "Components/Data/TableScroller",
  component: TableScroller,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof TableScroller>;

const COLUMNS = ["System", "Status", "Owner", "Environment", "Region", "Checks", "SLO", "Updated"];

/**
 * A wide, long table: scroll the page and the sideways scrollbar stays at the
 * bottom of the screen. Tab into the table and use the arrow keys to scroll.
 */
export const WideAndLong: Story = {
  render: () => (
    <div className="max-w-md overflow-clip rounded-md border border-border bg-card">
      <TableScroller ariaLabel="Systems">
        <table className="min-w-[56rem] text-sm">
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} className="px-3 py-2 text-left font-medium">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 40 }, (_, row) => (
              <tr key={row} className="border-t border-border">
                {COLUMNS.map((column) => (
                  <td key={column} className="px-3 py-2">
                    {column} {row + 1}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroller>
    </div>
  ),
};
