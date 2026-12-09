import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { SystemMultiSelect } from "../src/components/SystemMultiSelect";

const meta: Meta<typeof SystemMultiSelect> = {
  title: "Components/Forms/SystemMultiSelect",
  component: SystemMultiSelect,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Searchable, counted multi-select of systems. Options are sorted by name and filtered by a substring search. It takes the list as a prop, so the host decides which systems the user may pick (see the RLAC picker rules).",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof SystemMultiSelect>;

const systems = [
  { id: "s1", name: "Checkout API" },
  { id: "s2", name: "Billing API" },
  { id: "s3", name: "Search" },
  { id: "s4", name: "Auth service" },
];

const Demo = () => {
  const [selectedIds, setSelectedIds] = useState<string[]>(["s2"]);
  return (
    <div className="w-80">
      <SystemMultiSelect
        systems={systems}
        selectedIds={selectedIds}
        onChange={setSelectedIds}
      />
    </div>
  );
};

export const Default: Story = { render: () => <Demo /> };

export const Empty: Story = {
  render: () => (
    <div className="w-80">
      <SystemMultiSelect systems={[]} selectedIds={[]} onChange={() => {}} />
    </div>
  ),
};
