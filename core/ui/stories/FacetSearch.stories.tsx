import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { FacetSearch } from "../src/components/DataTable/FacetSearch";

const options = ["DNS record", "PostgreSQL", "TCP port", "Website or API"].map((label) => ({
  value: label,
  label,
}));

/** The searchable filter of a list (`kind: "search"`), for a filter with many options. */
const meta: Meta<typeof FacetSearch> = {
  title: "Data/FacetSearch",
  component: FacetSearch,
};
export default meta;

const Example = ({ initial, disabled }: { initial: string; disabled?: boolean }) => {
  const [selected, setSelected] = useState(initial);
  return (
    <FacetSearch
      name="Filter by type"
      any={{ value: "", label: "Any type" }}
      options={options}
      selected={selected}
      onSelect={setSelected}
      disabled={disabled}
    />
  );
};

export const AnyType: StoryObj = { render: () => <Example initial="" /> };
export const OneTypePicked: StoryObj = { render: () => <Example initial="PostgreSQL" /> };
export const Disabled: StoryObj = { render: () => <Example initial="" disabled /> };
